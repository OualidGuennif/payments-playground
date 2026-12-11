// Spec: knowledge/components/adyen-digital.md
// Merchant-initiated transactions on a card stored earlier.
import { claimTimeline, countTest, visitorShopperReference } from "@suite/platform/base-api.ts";
import { rejectRawCardData } from "@suite/platform/sanitize.ts";
import { status } from "elysia";
import { context, profileClient } from "../context.ts";
import { object, amountFrom } from "../input.ts";
import { recordedCall, settleAttempt } from "../orders.ts";
import { Elysia } from "elysia";

export const mitRoutes = new Elysia().post(
  "/api/digital/mit",
  async ({ body: rawBody, request: http }) => {
    const body = object(rawBody);
    rejectRawCardData(body);
    const token = String(body.storedPaymentMethodId ?? "");
    if (!token) return status(400, { error: "storedPaymentMethodId is required." });
    // A token is charged under the reference of the visitor asking, never one the body names:
    // Adyen refuses a token stored under another reference, so nobody charges another's card.
    const shopperReference = await visitorShopperReference(context, http);
    const amount = amountFrom(body.amount);
    const { client, secrets, id: profileId } = await profileClient(http);
    const order = context.repository.createOrder({
      appId: "digital",
      flow: "mit",
      amount,
      metadata: { profileId },
    });
    await claimTimeline(context, http, order.id);
    countTest(context, http);
    const attempt = context.repository.createAttempt({
      orderId: order.id,
      amount,
      state: "created",
      paymentMethod: "storedPaymentMethod",
    });
    const request = {
      amount,
      reference: order.reference,
      merchantAccount: secrets.merchantAccount,
      // /payments requires channel on every call, MIT included.
      channel: "Web",
      paymentMethod: { storedPaymentMethodId: token },
      shopperReference,
      shopperInteraction: "ContAuth",
      recurringProcessingModel:
        body.recurringProcessingModel === "Subscription" ? "Subscription" : "UnscheduledCardOnFile",
    };
    const result = await recordedCall({
      correlationId: order.id,
      name: "MIT Checkout API /payments",
      endpoint: "https://checkout-test.adyen.com/v72/payments",
      request,
      execute: () => client.payments(request, crypto.randomUUID()),
    });
    const resolution = settleAttempt(order, attempt, result);
    return status(201, { correlationId: order.id, result, resolution });
  },
);
