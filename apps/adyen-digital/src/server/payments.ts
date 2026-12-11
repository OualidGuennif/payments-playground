// Spec: knowledge/components/adyen-digital.md
// One /payments call, shared by the Advanced and API-only routes.
import {
  claimTimeline,
  countTest,
  visitorMade,
  visitorShopperReference,
} from "@suite/platform/base-api.ts";
import type { OrderAggregate } from "@suite/platform/types.ts";
import { rejectRawCardData } from "@suite/platform/sanitize.ts";
import { requestOrigin, shopperIp } from "@suite/platform/security.ts";
import { status } from "elysia";
import { context, profileClient } from "./context.ts";
import { object, sanitizePaymentMethod, orderReference, amountFrom } from "./input.ts";
import { recordedCall, settleAttempt } from "./orders.ts";
import { buildPaymentRequest } from "./requests.ts";

/**
 * Whether a payment may go into the order its body names. The only order a browser names is the
 * one /partial-orders made for a gift card and the rest, so it must be that kind, made by this
 * visitor under the profile now selected. Anyone else's order, and a Sessions, Pay by Link or MIT
 * order whose answers come from their own path, is never written to.
 */
export function mayContinue(
  order: OrderAggregate,
  made: boolean,
  profileId: string,
  madeUnder: unknown,
): boolean {
  return made && madeUnder === profileId && order.flow === "partial-payment";
}

/**
 * /payments for the Advanced flow, and for API only once its PCI boundary
 * check passed.
 */
export async function createPayment(
  body: Record<string, unknown>,
  http: Request,
  remoteAddress?: string,
  metadataFlow: "advanced" | "api-only" = "advanced",
) {
  rejectRawCardData(body.paymentMethod);
  const amount = amountFrom(body.amount);
  const { client, secrets, id: profileId } = await profileClient(http);
  const existingOrder =
    body.orderId === undefined ? undefined : context.repository.getOrder(String(body.orderId));
  if (
    body.orderId !== undefined &&
    (!existingOrder ||
      !mayContinue(
        existingOrder,
        await visitorMade(context, http, existingOrder.id),
        profileId,
        context.repository.orderMetadata(existingOrder.id).profileId,
      ))
  ) {
    return status(404, { error: "Order not found." });
  }
  const order =
    existingOrder ??
    context.repository.createOrder({
      appId: "digital",
      flow: String(body.flow ?? "advanced-dropin"),
      amount,
      metadata: { profileId },
    });
  // An order the body names keeps the maker it has.
  if (!existingOrder) await claimTimeline(context, http, order.id);
  // Each payment is a test, a second one into the same order too (ADR-036).
  countTest(context, http);
  // A payment into an Adyen order charges its share (a gift card's balance,
  // then the rest), not the whole order, and never more than the order.
  const adyenOrder = orderReference(body.order);
  if (
    adyenOrder &&
    (amount.currency !== order.amount.currency || amount.value > order.amount.value)
  ) {
    return status(400, { error: "A partial payment cannot exceed its order." });
  }
  const paymentMethod = sanitizePaymentMethod(object(body.paymentMethod));
  const attempt = context.repository.createAttempt({
    orderId: order.id,
    amount,
    state: "created",
    paymentMethod: String(paymentMethod.type ?? "unknown"),
  });
  const idempotencyKey = crypto.randomUUID();
  const origin = requestOrigin(http, context.config.publicOrigin);
  // Used by Adyen's risk checks, and required for Visa and JCB 3DS2 when
  // shopperEmail is missing. Taken from the connection, never the body.
  const ip = shopperIp(http, remoteAddress);
  const request = buildPaymentRequest({
    body,
    secrets,
    order,
    origin,
    shopperReference: await visitorShopperReference(context, http),
    paymentMethod,
    metadataFlow,
    ip,
    adyenOrder,
    amount,
  });
  const result = await recordedCall({
    correlationId: order.id,
    name: "Checkout API /payments",
    endpoint: "https://checkout-test.adyen.com/v72/payments",
    request,
    execute: () => client.payments(request, idempotencyKey),
  });
  return status(201, {
    correlationId: order.id,
    attemptId: attempt.id,
    result,
    resolution: settleAttempt(order, attempt, result),
  });
}
