// Spec: knowledge/components/adyen-digital.md
// Adyen's standard webhooks in, and what arrived for an order out.
import { visitorTimeline } from "@suite/platform/base-api.ts";
import { verifyStandardHmac } from "@suite/platform/hmac.ts";
import type { JsonValue } from "@suite/platform/types.ts";
import { status } from "elysia";
import { context } from "../context.ts";
import {
  applyWebhookItem,
  correlateWebhook,
  storedProfileOf,
  webhookDedupeKey,
  webhookEventType,
  webhookItems,
} from "../webhook-items.ts";
import { Elysia } from "elysia";

// Anyone may post here: past this many unsigned items in one delivery, the rest are refused
// without a row. Signed items are Adyen's and are all applied, however many a batch holds.
const UNSIGNED_RECORDED_MAX = 10;

export const webhookRoutes = new Elysia()
  .post(
    "/webhook",
    async ({ body: payload }) => {
      // Only the default profile's HMAC key opens without a browser (ADR-024).
      const hmacKey = context.config.defaultSecrets.hmacKey;
      let invalid = 0;

      for (const item of webhookItems(payload)) {
        if (await verifyStandardHmac(item, hmacKey)) {
          applyWebhookItem(item, true, payload);
          continue;
        }
        // An order made under a stored profile: its item waits, unapplied, for that profile's
        // browser to bring the key that opens its HMAC key.
        const order = correlateWebhook(item);
        const profileId = storedProfileOf(order);
        if (
          order &&
          profileId &&
          context.repository.awaitProfileKey({
            appId: "digital",
            profileId,
            orderId: order.id,
            // The signature is part of the key, so a forged copy arriving first cannot keep
            // the genuine item out.
            dedupeKey: `${webhookDedupeKey(item, webhookEventType(item, payload))}:${
              item.additionalData?.hmacSignature ?? ""
            }`,
            item,
          })
        ) {
          continue;
        }
        invalid += 1;
        if (invalid <= UNSIGNED_RECORDED_MAX) applyWebhookItem(item, false, payload);
      }

      if (invalid) return status(401, { error: "Invalid or missing HMAC signature." });
      return status(202, "[accepted]");
    },
    { parse: "json" },
  )
  .get("/api/digital/webhooks/:correlationId", async ({ params, request }) => {
    const entries = (await visitorTimeline(context, request, params.correlationId)).filter(
      (entry) => entry.kind === "webhook",
    );
    return {
      waiting: entries.length === 0,
      entries: entries as unknown as JsonValue,
    };
  });
