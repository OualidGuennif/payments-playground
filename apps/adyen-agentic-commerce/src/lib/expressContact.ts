// Spec: knowledge/components/adyen-agentic-commerce.md
// The contact a wallet shares when an express payment is authorised (owner, 2026-12-02): an
// email, a first name, a last name and a phone, read from each wallet's own answer. The store
// checks them again; a wallet that shares less places no order.
import { DELIVERY_AREA, deliversTo, METHODS, type ShipTo } from "./delivery";
import { money } from "./money";

export type ExpressContact = { email: string; firstName: string; lastName: string; phone: string };

// Where the store delivers: a wallet's sheet is told before the payment, and the store checks
// the address again with the claim.
export { DELIVERY_AREA, deliversTo };

// The store's refusals of an express claim that mean the wallets' price no longer stands: the bag
// or its session changed, or the welcome offer was withdrawn and the total with it. The wallets
// are then drawn again at the store's new price, and the page reads that price again too, so the
// total shown is the one the wallets charge.
export const repricedRefusal = (code: unknown): boolean =>
  code === "checkout_changed" || code === "welcome_offer_ineligible";

// The store's refusals, just before the payment is sent, after which this session can never pay: the
// wallets are drawn again on a new one. Another payment in progress or a limit reached leaves the
// session as it was, and so may an answer that never came.
const SESSION_OVER = new Set<unknown>([
  "checkout_changed",
  "checkout_not_payable",
  "not_found",
  "session_failed",
]);
export const sessionOver = (code: unknown): boolean => SESSION_OVER.has(code);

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
// had nowhere to enter an address). The store checks it again and delivers in Europe only.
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

/** Google Pay: the sheet's shipping address, complete or not at all. */
export function googlePayAddress(authorizedEvent: unknown): ShipTo | undefined {
  const shipping = record(record(authorizedEvent).shippingAddress);
  const address = {
    name: text(shipping.name),
    street: [shipping.address1, shipping.address2, shipping.address3]
      .map(text)
      .filter(Boolean)
      .join(", "),
    postalCode: text(shipping.postalCode),
    city: text(shipping.locality),
    country: text(shipping.countryCode).toUpperCase(),
  };
  return Object.values(address).every(Boolean) ? address : undefined;
}

// Google Pay's sheet also lets the shopper choose how the order ships (owner, 2026-12-03, as
// Adyen's Google Pay express guide sets it): standard or express, each at the fee and total the
// store gave with the session. The store prices the chosen one again with the claim.
export type ExpressMethod = "standard" | "express";
export type ExpressDelivery = {
  method: string;
  subtotal: number;
  discount: number;
  options: { id: ExpressMethod; fee: number; total: number }[];
};

const optionOf = (delivery: ExpressDelivery, id: unknown) =>
  delivery.options.find((o) => o.id === id) ??
  delivery.options.find((o) => o.id === delivery.method) ??
  delivery.options[0];

/** Google Pay: the delivery method chosen in the sheet, when it is one the store offered. */
export function googlePayMethod(
  authorizedEvent: unknown,
  delivery: ExpressDelivery,
): ExpressMethod | undefined {
  const id = record(record(authorizedEvent).shippingOptionData).id;
  return delivery.options.find((o) => o.id === id)?.id;
}

// Google's sheet takes amounts as decimal strings, two digits for euros.
const decimal = (minor: number) => (minor / 100).toFixed(2);

/** The sheet's delivery options, the store's method (or the one just chosen) selected. */
export function googlePayOptions(delivery: ExpressDelivery, selected?: unknown) {
  return {
    defaultSelectedOptionId: optionOf(delivery, selected)?.id ?? "standard",
    shippingOptions: delivery.options.map((o) => {
      const method = METHODS.find((m) => m.id === o.id);
      return {
        id: o.id,
        label: `${method?.label ?? o.id} · ${o.fee ? money(o.fee) : "Free"}`,
        description: method?.timing ?? "",
      };
    }),
  };
}

/** The sheet's lines and total for one delivery option, from the store's own prices. */
export function googlePayTransaction(delivery: ExpressDelivery, selected?: unknown) {
  const option = optionOf(delivery, selected);
  return {
    displayItems: [
      { label: "Subtotal", type: "SUBTOTAL" as const, price: decimal(delivery.subtotal) },
      ...(delivery.discount
        ? [
            {
              label: "Welcome offer",
              type: "DISCOUNT" as const,
              price: decimal(-delivery.discount),
            },
          ]
        : []),
      { label: "Delivery", type: "LINE_ITEM" as const, price: decimal(option?.fee ?? 0) },
    ],
    countryCode: "FR",
    currencyCode: "EUR",
    totalPriceStatus: "FINAL" as const,
    totalPrice: decimal(option?.total ?? 0),
    totalPriceLabel: "Total",
  };
}

/**
 * Google Pay's sheet changed (opened, another address, another delivery option): what it shows
 * next. An address the store does not deliver to is said in the sheet, before any payment; otherwise the lines
 * and total of the option now chosen, and the options again when the address moved.
 */
export function googlePayChange(delivery: ExpressDelivery, intermediate: unknown) {
  const data = record(intermediate);
  const country = record(data.shippingAddress).countryCode;
  if (country !== undefined && !deliversTo(country))
    return {
      error: {
        reason: "SHIPPING_ADDRESS_UNSERVICEABLE" as const,
        message: DELIVERY_AREA,
        intent: "SHIPPING_ADDRESS" as const,
      },
    };
  const chosen = record(data.shippingOptionData).id;
  const newTransactionInfo = googlePayTransaction(delivery, chosen);
  if (data.callbackTrigger === "SHIPPING_OPTION") return { newTransactionInfo };
  return { newShippingOptionParameters: googlePayOptions(delivery, chosen), newTransactionInfo };
}

// PayPal shares a phone only when the merchant's PayPal account asks for one (owner, 2026-12-03: a
// guest's PayPal express never paid), so its contact stands on the email and the name.
/** PayPal: the payer of the approved order, with a phone when PayPal shared one. */
export function payPalContact(authorizedEvent: unknown): ExpressContact | undefined {
  const payer = record(record(authorizedEvent).payer);
  const name = record(payer.name);
  const phone = record(record(payer.phone).phone_number);
  const contact = {
    email: text(payer.email_address),
    firstName: text(name.given_name),
    lastName: text(name.surname),
    phone: text(phone.national_number),
  };
  return contact.email && contact.firstName && contact.lastName ? contact : undefined;
}

/** PayPal: where the approved order ships, complete or not at all. */
export function payPalAddress(authorizedEvent: unknown): ShipTo | undefined {
  const units = record(authorizedEvent).purchase_units;
  const shipping = record(record(Array.isArray(units) ? units[0] : undefined).shipping);
  const place = record(shipping.address);
  const address = {
    name: text(record(shipping.name).full_name),
    street: [place.address_line_1, place.address_line_2].map(text).filter(Boolean).join(", "),
    postalCode: text(place.postal_code),
    city: text(place.admin_area_2),
    country: text(place.country_code).toUpperCase(),
  };
  return Object.values(address).every(Boolean) ? address : undefined;
}

// PayPal names the option chosen in its lightbox by the reference the store sent to Adyen, and
// by its label when it gives no reference back.
/** PayPal: the delivery method chosen in the lightbox, when it is one the store offered. */
export function payPalMethod(
  option: unknown,
  delivery: ExpressDelivery,
): ExpressMethod | undefined {
  const { id, label } = record(option);
  const named = METHODS.find((m) => typeof label === "string" && label.startsWith(m.label))?.id;
  return delivery.options.find((o) => o.id === id || o.id === named)?.id;
}
