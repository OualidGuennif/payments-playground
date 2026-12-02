// Spec: knowledge/components/adyen-agentic-commerce.md
// The contact a wallet shares when an express payment is authorised (owner, 2026-12-02): an
// email, a first name, a last name and a phone, read from each wallet's own answer. The store
// checks them again; a wallet that shares less places no order.
export type ExpressContact = { email: string; firstName: string; lastName: string; phone: string };

// The store's refusals of an express claim that mean the wallets' price no longer stands: the bag
// or its session changed, or the welcome offer was withdrawn and the total with it. The wallets
// are then drawn again at the store's new price, and the page reads that price again too, so the
// total shown is the one the wallets charge.
export const repricedRefusal = (code: unknown): boolean =>
  code === "checkout_changed" || code === "welcome_offer_ineligible";

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

// A wallet that gives one full name: the last word is the family name, the rest the given name.
export function splitName(full: string): { firstName: string; lastName: string } {
  const words = full.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { firstName: words[0] ?? "", lastName: "" };
  return { firstName: words.slice(0, -1).join(" "), lastName: words.at(-1) ?? "" };
}

const whole = (contact: ExpressContact): ExpressContact | undefined =>
  contact.email && contact.firstName && contact.lastName && contact.phone ? contact : undefined;

/** Apple Pay: the shipping contact asked for with name, email and phone (no postal address). */
export function applePayContact(authorizedEvent: unknown): ExpressContact | undefined {
  const payment = record(record(authorizedEvent).payment);
  const shipping = record(payment.shippingContact);
  const billing = record(payment.billingContact);
  return whole({
    email: text(shipping.emailAddress),
    firstName: text(shipping.givenName) || text(billing.givenName),
    lastName: text(shipping.familyName) || text(billing.familyName),
    phone: text(shipping.phoneNumber),
  });
}

/** Google Pay: the email, and the billing address's name and phone (format MIN, phone required). */
export function googlePayContact(authorizedEvent: unknown): ExpressContact | undefined {
  const data = record(authorizedEvent);
  const info = record(record(data.paymentMethodData).info);
  const billing = record(info.billingAddress);
  return whole({
    email: text(data.email),
    ...splitName(text(billing.name)),
    phone: text(billing.phoneNumber),
  });
}

/** PayPal: the payer of the approved order; PayPal shares a phone only when the payer has one. */
export function payPalContact(authorizedEvent: unknown): ExpressContact | undefined {
  const payer = record(record(authorizedEvent).payer);
  const name = record(payer.name);
  const phone = record(record(payer.phone).phone_number);
  return whole({
    email: text(payer.email_address),
    firstName: text(name.given_name),
    lastName: text(name.surname),
    phone: text(phone.national_number),
  });
}
