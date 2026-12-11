// Spec: knowledge/components/adyen-digital.md
// Reading a standard webhook delivery, finding the order it belongs to, and applying it.
import { cookiesOf } from "@suite/platform/base-api.ts";
import { type StandardWebhookItem, verifyStandardHmac } from "@suite/platform/hmac.ts";
import { sanitize } from "@suite/platform/sanitize.ts";
import { readProfileKeys } from "@suite/platform/security.ts";
import type { JsonValue, OrderAggregate } from "@suite/platform/types.ts";
import { context } from "./context.ts";
import { object } from "./input.ts";
import { resolveAndStore } from "./orders.ts";

export function webhookItems(payload: unknown): StandardWebhookItem[] {
  const root = object(payload);
  if (!Array.isArray(root.notificationItems)) return [root as StandardWebhookItem];
  return root.notificationItems.map(
    (entry) => object(object(entry).NotificationRequestItem) as StandardWebhookItem,
  );
}

/** The reference routes/back-office.ts gives a modification: its action, then the order's. */
const MODIFICATION_REFERENCE = /^(?:capture|cancel|refund)-(.+)$/;

export function correlateWebhook(item: StandardWebhookItem): OrderAggregate | undefined {
  const merchantReference = String(item.merchantReference ?? "");
  if (merchantReference) {
    const byReference = context.repository.getOrderByReference(merchantReference);
    if (byReference) return byReference;
  }
  // CAPTURE, CANCELLATION and REFUND carry the reference this server gave the
  // modification ("capture-<order>"): it names the order that asked. One PSP reference can sit
  // on two orders, and the first row found took the webhook of the other (owner, 2026-12-06).
  const asked = MODIFICATION_REFERENCE.exec(merchantReference)?.[1];
  if (asked) {
    const byModification = context.repository.getOrderByReference(asked);
    if (byModification) return byModification;
  }
  // A modification made elsewhere (the Customer Area) has no such reference: its payment is
  // found through the original PSP reference.
  for (const reference of [item.originalReference, item.pspReference]) {
    if (!reference) continue;
    const byPsp = context.repository.findOrderByPspReference(String(reference));
    if (byPsp) return byPsp;
  }
  // The HMAC does not cover additionalData: a visitor who reads their own signed item on their
  // timeline could put another order's link id in it and send it again. So the link id is asked
  // only when no signed field names an order, as each item of an order made here does.
  const linkId = String(object(item.additionalData).paymentLinkId ?? "");
  return linkId ? context.repository.findOrderByPaymentLinkId(linkId) : undefined;
}

export const MODIFICATION_EVENTS: Record<string, "capture" | "cancel"> = {
  CAPTURE: "capture",
  CANCELLATION: "cancel",
};

export function webhookDedupeKey(item: StandardWebhookItem, eventType: string): string {
  return [item.pspReference, item.originalReference, eventType, item.success].join(":");
}

export function webhookEventType(item: StandardWebhookItem, payload?: unknown): string {
  return String(item.eventCode ?? object(payload).type ?? "UNKNOWN");
}

/** Records one item with its HMAC verdict and, when it is valid, applies it to its order. */
const short = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? String(value).slice(0, 80) : undefined;

export function unsignedSummary(item: StandardWebhookItem): JsonValue {
  const summary: Record<string, string> = {};
  for (const [key, value] of [
    ["eventCode", item.eventCode],
    ["pspReference", item.pspReference],
    ["merchantReference", item.merchantReference],
    ["success", item.success],
  ] as const) {
    const kept = short(value);
    if (kept !== undefined) summary[key] = kept;
  }
  return summary;
}

export function applyWebhookItem(item: StandardWebhookItem, hmacValid: boolean, payload?: unknown) {
  const order = correlateWebhook(item);
  const eventType = webhookEventType(item, payload);
  const bound = (value: string, max: number) => (hmacValid ? value : value.slice(0, max));
  const correlationId = order?.id ?? bound(String(item.merchantReference ?? "unmatched"), 100);
  context.repository.recordWebhook({
    appId: "digital",
    dedupeKey: bound(webhookDedupeKey(item, eventType), 300),
    correlationId,
    eventType: bound(eventType, 80),
    pspReference:
      item.pspReference === undefined ? undefined : bound(String(item.pspReference), 80),
    hmacValid,
    // An unsigned item is anyone's text: the timeline shows that it came and what it claimed to
    // be, a few bounded fields, never its body (F8, F13).
    payload: hmacValid ? sanitize(item) : unsignedSummary(item),
  });
  if (!hmacValid || !order) return;

  const success = String(item.success).toLowerCase() === "true";
  if (eventType === "AUTHORISATION") {
    const amount = {
      value: Number(item.amount?.value ?? order.amount.value),
      currency: String(item.amount?.currency ?? order.amount.currency),
    };
    let attempt = context.repository
      .listAttempts(order.id)
      .find((value) => value.pspReference === item.pspReference);
    if (!attempt) {
      attempt = context.repository.createAttempt({
        orderId: order.id,
        amount,
        paymentMethod: String(item.paymentMethod ?? "unknown"),
        pspReference: item.pspReference,
        state: success ? "authorised" : "refused",
        refusalReason: success ? undefined : String(item.reason ?? "Refused"),
      });
    } else {
      context.repository.updateAttempt(attempt.id, {
        state: success ? "authorised" : "refused",
        pspReference: item.pspReference,
        refusalReason: success ? undefined : String(item.reason ?? "Refused"),
      });
    }
    if (success) {
      context.repository.recordPaymentPart({
        orderId: order.id,
        attemptId: attempt.id,
        pspReference: item.pspReference,
        amount,
        state: "authorised",
      });
    }
  }

  const modification = MODIFICATION_EVENTS[eventType];
  resolveAndStore(order, {
    orderClosedWebhook: eventType === "ORDER_CLOSED" ? { success } : undefined,
    modificationWebhook: modification ? { kind: modification, success } : undefined,
  });
}

/**
 * The stored profile an order was made under, when a webhook for it may wait for that
 * profile's browser key (ADR-024).
 */
export function storedProfileOf(order: OrderAggregate | undefined): string | undefined {
  if (!order) return undefined;
  const profileId = context.repository.orderMetadata(order.id).profileId;
  return typeof profileId === "string" && context.profiles.exists(profileId)
    ? profileId
    : undefined;
}

/**
 * A stored profile's HMAC key opens only with its browser's key, so its webhook items wait
 * until a request from that browser arrives; this verifies them with the key and applies the
 * valid ones before the request reads anything (ADR-024).
 */
export async function settleAwaitingWebhooks(request: Request): Promise<void> {
  const keys = readProfileKeys(cookiesOf(request), "digital");
  for (const profileId of keys.keys()) {
    const waiting = context.repository.awaitingWebhooks(profileId);
    if (waiting.length === 0) continue;
    const secrets = await context.profiles.getSecrets(profileId, keys);
    if (!secrets?.hmacKey) continue;
    for (const { id, item } of waiting) {
      const valid = await verifyStandardHmac(item as StandardWebhookItem, secrets.hmacKey);
      try {
        context.repository.settleAwaitingWebhook(id, () =>
          applyWebhookItem(item as StandardWebhookItem, valid),
        );
      } catch (error) {
        // Adyen was already answered 202, so the item stays waiting for the next request
        // instead of failing the one the browser made.
        context.repository.audit({
          appId: "digital",
          correlationId: id,
          action: "webhook.settle",
          outcome: "error",
          payload: { message: error instanceof Error ? error.message : String(error) },
        });
      }
    }
  }
}
