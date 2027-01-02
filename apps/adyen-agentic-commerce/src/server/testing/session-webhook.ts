// Adyen's AUTHORISATION webhook for a session's payment, as the store applies it once its HMAC is
// checked: in tests too it is the only thing that settles a session payment (ADR-034).
// Spec: knowledge/components/adyen-agentic-commerce.md
import type { PaymentRecord } from "../commerce/model";
import { applyNotification } from "../commerce/webhooks";
import { list } from "../core/db";

export function sessionWebhook(
  sessionId: string,
  pspReference: string,
  options: { amount?: number; refused?: boolean; method?: string } = {},
): string {
  const record = list<PaymentRecord>("payments").find((p) => p.sessionId === sessionId);
  return applyNotification({
    eventCode: "AUTHORISATION",
    success: options.refused ? "false" : "true",
    merchantReference: record?.reference,
    pspReference,
    paymentMethod: options.method ?? "visa",
    ...(options.amount === undefined ? {} : { amount: { value: options.amount, currency: "EUR" } }),
  });
}
