// Spec: knowledge/components/adyen-agentic-commerce.md
// The contact a wallet shares when an express payment is authorised (owner, 2026-12-02): an
// email, a first name, a last name and a phone, read from each wallet's own answer. The store
// checks them again; a wallet that shares less places no order.
import type { ShipTo } from "./delivery";

export type ExpressContact = { email: string; firstName: string; lastName: string; phone: string };

// The one country the store delivers to; Apple Pay's sheet is told before the payment, and the
// store checks the address again with the claim.
export const deliversTo = (countryCode: unknown): boolean =>
  typeof countryCode === "string" && countryCode.trim().toUpperCase() === "FR";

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

/** Apple Pay: the shipping contact's name, email and phone. */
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

// Where the order goes, when the wallet's sheet asks for it (owner, 2026-12-03: Apple Pay's sheet
// had nowhere to enter an address). The store checks it again and delivers in France only.
/** Apple Pay: the shipping contact's postal address, complete or not at all. */
export function applePayAddress(authorizedEvent: unknown): ShipTo | undefined {
  const shipping = record(record(record(authorizedEvent).payment).shippingContact);
  const lines = Array.isArray(shipping.addressLines)
    ? shipping.addressLines.map(text).filter(Boolean)
    : [];
  const address = {
    name: [text(shipping.givenName), text(shipping.familyName)].filter(Boolean).join(" "),
    street: lines.join(", "),
    postalCode: text(shipping.postalCode),
    city: text(shipping.locality),
    country: text(shipping.countryCode).toUpperCase(),
  };
  return Object.values(address).every(Boolean) ? address : undefined;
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
