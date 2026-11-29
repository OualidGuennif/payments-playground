// Spec: knowledge/components/adyen-digital.md
// The wiki's bonus (ADR-027): the bodies this playground sends to /sessions and /payments, built
// by the request builders themselves so the page cannot drift from the server. Every account,
// shopper, order and card value is a placeholder, and nothing here is sent anywhere.
import type { OrderAggregate, ProfileSecrets } from "@suite/platform/types.ts";
import { buildPaymentRequest, buildSessionRequest } from "./requests.ts";

/** What a reader replaces with their own value. */
export const SAMPLE = {
  merchantAccount: "YOUR_MERCHANT_ACCOUNT",
  shopperReference: "YOUR_SHOPPER_REFERENCE",
  orderReference: "YOUR_ORDER_REFERENCE",
  orderId: "YOUR_ORDER_ID",
  origin: "https://your-shop.example",
  shopperEmail: "shopper@example.com",
  fromAdyenWeb: "FROM_ADYEN_WEB",
} as const;

// A fixed instant: the page is static, and a sample that moved with the clock would change the
// build's output on every run.
const SAMPLE_TIME = "2027-01-15T10:00:00.000Z";
const SAMPLE_EXPIRY = "2027-01-15T10:25:00.000Z";

const ORDER: OrderAggregate = {
  id: SAMPLE.orderId,
  reference: SAMPLE.orderReference,
  appId: "digital",
  flow: "sessions-dropin",
  state: "open",
  amount: { value: 4200, currency: "EUR" },
  paidValue: 0,
  createdAt: SAMPLE_TIME,
  updatedAt: SAMPLE_TIME,
};

const SECRETS: ProfileSecrets = { merchantAccount: SAMPLE.merchantAccount };

const BODY = { countryCode: "FR", shopperLocale: "fr-FR", shopperEmail: SAMPLE.shopperEmail };

/** The body of `POST /sessions`, as `routes/sessions.ts` builds it. */
export function sampleSessionRequest(): Record<string, unknown> {
  return buildSessionRequest({
    body: BODY,
    secrets: SECRETS,
    order: ORDER,
    origin: SAMPLE.origin,
    shopperReference: SAMPLE.shopperReference,
    expiresAt: SAMPLE_EXPIRY,
  });
}

/** The body of `POST /payments` for a card, as `payments.ts` builds it for the Advanced flow. */
export function samplePaymentRequest(): Record<string, unknown> {
  return buildPaymentRequest({
    body: {
      ...BODY,
      // What Adyen Web hands over in state.data; the server forwards an allowlist of it.
      riskData: { clientData: SAMPLE.fromAdyenWeb },
      browserInfo: {
        acceptHeader: "*/*",
        colorDepth: 24,
        language: "fr-FR",
        javaEnabled: false,
        screenHeight: 1080,
        screenWidth: 1920,
        userAgent: "Mozilla/5.0 (the shopper's browser)",
        timeZoneOffset: -60,
      },
      shopperConversionId: "00000000-0000-4000-8000-000000000000",
    },
    secrets: SECRETS,
    order: { ...ORDER, flow: "advanced-dropin" },
    origin: SAMPLE.origin,
    shopperReference: SAMPLE.shopperReference,
    paymentMethod: {
      type: "scheme",
      encryptedCardNumber: SAMPLE.fromAdyenWeb,
      encryptedExpiryMonth: SAMPLE.fromAdyenWeb,
      encryptedExpiryYear: SAMPLE.fromAdyenWeb,
      encryptedSecurityCode: SAMPLE.fromAdyenWeb,
      holderName: "Test Shopper",
    },
    metadataFlow: "advanced",
    // An address from the range reserved for documentation (RFC 5737).
    ip: "203.0.113.42",
    amount: ORDER.amount,
  });
}

// A branch that fits on one line stays on one: the two bodies then read in a screen each.
const INLINE_WIDTH = 64;

function inline(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(inline).join(", ")}]`;
  if (value !== null && typeof value === "object") {
    const fields = Object.entries(value).map(
      ([key, field]) => `${JSON.stringify(key)}: ${inline(field)}`,
    );
    return fields.length ? `{ ${fields.join(", ")} }` : "{}";
  }
  return JSON.stringify(value);
}

function laidOut(value: unknown, depth: number): string {
  const flat = inline(value);
  if (value === null || typeof value !== "object" || flat.length <= INLINE_WIDTH) return flat;
  const pad = "  ".repeat(depth + 1);
  const close = "  ".repeat(depth);
  const rows = Array.isArray(value)
    ? value.map((item) => pad + laidOut(item, depth + 1))
    : Object.entries(value).map(
        ([key, field]) => `${pad}${JSON.stringify(key)}: ${laidOut(field, depth + 1)}`,
      );
  const [open, end] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
  return `${open}\n${rows.join(",\n")}\n${close}${end}`;
}

/** A request body as the page prints it: valid JSON, short branches on one line. */
export function printed(body: Record<string, unknown>): string {
  return laidOut(body, 0);
}
