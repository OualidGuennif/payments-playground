// Spec: knowledge/components/adyen-agentic-commerce.md
// A guest's contact for the delivery (owner, 2026-12-02): a first name, a last name and a phone
// number, required before a guest pays and kept in a guest record, so the store knows a returning
// guest's details without an account. The record is never read back by a typed email alone.
import { createHash } from "node:crypto";
import { DELIVERY_COUNTRIES, type ShipTo } from "../../lib/delivery";
import { get, put } from "../core/db";
import { type Assessment, buyerOf, updateCheckout } from "./checkouts";
import { type Buyer, type Checkout, err, now } from "./model";

export type GuestDetails = { first_name: string; last_name: string; phone_number: string };
export type Guest = GuestDetails & {
  id: string;
  email: string;
  lastCheckoutId: string;
  createdAt: string;
  updatedAt: string;
};

const MAX_NAME = 60;
// A printable name: no control character, and no angle bracket a page could read as markup.
const NAME = /^[^\p{Cc}<>]+$/u;

export function nameOf(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.trim().replace(/\s+/g, " ");
  return name && name.length <= MAX_NAME && NAME.test(name) ? name : undefined;
}

/** A phone as `+` and digits, 6 to 15 of them (E.164's length); anything else is no phone. */
export function phoneOf(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 32) return undefined;
  const typed = value.trim();
  if (!/^\+?[\d\s().-]+$/.test(typed)) return undefined;
  const digits = typed.replace(/\D/g, "");
  if (digits.length < 6 || digits.length > 15) return undefined;
  return `${typed.startsWith("+") ? "+" : ""}${digits}`;
}

/** The three details from a browser's body, or the refusal a person reads in plain words. */
export function parseGuestDetails(input: Record<string, unknown>): GuestDetails {
  const first = nameOf(input.firstName);
  const last = nameOf(input.lastName);
  const phone = phoneOf(input.phone);
  if (!first || !last || !phone)
    throw err(
      400,
      "invalid_buyer_details",
      "A first name, a last name and a phone number are required",
      "$.buyer",
      "requires_buyer_input",
    );
  return { first_name: first, last_name: last, phone_number: phone };
}

export const hasGuestDetails = (buyer: Buyer | undefined): boolean =>
  Boolean(buyer?.first_name && buyer.last_name && buyer.phone_number);

/** A checkout no account owns is paid only with the guest's three details on it. */
export function requireGuestDetails(checkout: Checkout): void {
  if (checkout.customerId || hasGuestDetails(checkout.buyer)) return;
  throw err(
    409,
    "missing_buyer_details",
    "A first name, a last name and a phone number are required before a guest pays",
    "$.buyer",
    "requires_buyer_input",
  );
}

const guestId = (email: string) =>
  `gst_${createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 32)}`;

/** Keeps the guest's contact under their email; a later order's details replace the earlier. */
export function rememberGuest(checkout: Checkout): Guest | undefined {
  const buyer = checkout.buyer;
  if (checkout.customerId || !buyer?.email || !hasGuestDetails(buyer)) return undefined;
  const id = guestId(buyer.email);
  const known = get<Guest>("guests", id);
  return put<Guest>("guests", id, {
    id,
    email: buyer.email,
    first_name: buyer.first_name as string,
    last_name: buyer.last_name as string,
    phone_number: buyer.phone_number as string,
    lastCheckoutId: checkout.id,
    createdAt: known?.createdAt ?? now(),
    updatedAt: now(),
  });
}

export const guestByEmail = (email: string): Guest | undefined =>
  get<Guest>("guests", guestId(email));

/**
 * The guest's contact from the store's own pages. The email fills a gap once and never changes;
 * the three details come with it, or alone on a checkout that has its email but lacks one.
 */
export function setGuestContact(checkout: Checkout, input: Record<string, unknown>): Checkout {
  const set = buyerOf(checkout)?.email;
  const typed = typeof input.email === "string" ? input.email.trim() : "";
  const other = set !== undefined && typed !== "" && typed.toLowerCase() !== set.toLowerCase();
  if (set && (other || hasGuestDetails(checkout.buyer)))
    throw err(409, "email_set", "This checkout already has an email", "$.buyer.email");
  if (!set && !typed) throw err(400, "invalid_email", "buyer.email is required", "$.buyer.email");
  const details = parseGuestDetails(input);
  const updated = updateCheckout(checkout, {
    buyer: { ...checkout.buyer, ...details, email: set ?? typed },
  });
  rememberGuest(updated);
  return updated;
}

/**
 * What an order needs of its buyer: an email, and a guest's three details. A payment whose wallet
 * could share no phone (PayPal, `phoneWaived` on its record) needs the email and the name alone.
 */
export const hasContact = (checkout: Checkout, phoneWaived = false): boolean =>
  Boolean(buyerOf(checkout)?.email) &&
  (Boolean(checkout.customerId) ||
    hasGuestDetails(checkout.buyer) ||
    (phoneWaived && Boolean(checkout.buyer?.first_name && checkout.buyer.last_name)));

/** An express session may start on a checkout that lacks nothing but the buyer's email. */
export const lacksOnlyEmail = (assessment: Assessment): boolean =>
  assessment.status === "incomplete" &&
  assessment.messages.length > 0 &&
  assessment.messages.every((m) => m.code === "missing_buyer_email");

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * The buyer a wallet's contact makes of a checkout that still lacks one; nothing when the checkout
 * has its contact: an account's, or one already given, is never replaced. A contact the store
 * cannot read is refused here, before anything is claimed or saved. PayPal shares a phone only when
 * the merchant's PayPal account asks for one, so its claim alone may come without (owner,
 * 2026-12-03: a guest's PayPal express never paid).
 */
export function expressBuyer(
  checkout: Checkout,
  input: Record<string, unknown>,
  phoneOptional = false,
): Buyer | undefined {
  if (hasContact(checkout)) return undefined;
  const set = buyerOf(checkout)?.email;
  const typed = typeof input.email === "string" ? input.email.trim() : "";
  if (!set && (typed.length > 254 || !EMAIL.test(typed)))
    throw err(400, "invalid_email", "buyer.email is not an email address", "$.buyer.email");
  const details = checkout.customerId
    ? {}
    : phoneOptional && !phoneOf(input.phone)
      ? guestNames(input)
      : parseGuestDetails(input);
  return { ...checkout.buyer, ...details, email: set ?? typed };
}

function guestNames(input: Record<string, unknown>) {
  const first = nameOf(input.firstName);
  const last = nameOf(input.lastName);
  if (!first || !last)
    throw err(
      400,
      "invalid_buyer_details",
      "A first name and a last name are required",
      "$.buyer",
      "requires_buyer_input",
    );
  return { first_name: first, last_name: last };
}

/**
 * The delivery method a wallet's sheet let the shopper choose (Google Pay, owner 2026-12-03), or
 * nothing when the wallet sent none. A sheet only ever offers the two methods that ship: a pickup
 * point, or anything else, is refused here, before anything is claimed or saved.
 */
export function expressMethod(input: unknown): "standard" | "express" | undefined {
  if (input === undefined || input === null) return undefined;
  if (input === "standard" || input === "express") return input;
  throw err(
    400,
    "invalid_delivery",
    "The delivery method is standard or express",
    "$.fulfillment",
    "requires_buyer_input",
  );
}

const MAX_STREET = 100;

// A French postal code is five digits; another country's is 3 to 10 letters, digits, spaces or
// hyphens ("N1C 4AG", "00-113"), which is as far as the store reads a foreign code.
export function postalOf(value: unknown, country: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (country === "FR") return /^\d{5}$/.test(value) ? value : undefined;
  const code = value.trim().replace(/\s+/g, " ");
  return /^[A-Za-z0-9][A-Za-z0-9 -]{1,8}[A-Za-z0-9]$/.test(code) ? code : undefined;
}

export function lineOf(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const line = value.trim().replace(/\s+/g, " ");
  return line && line.length <= max && NAME.test(line) ? line : undefined;
}

/**
 * The delivery address a wallet's sheet gave with its payment (Apple Pay, owner 2026-12-03), or
 * nothing when the wallet sent none. The store delivers in Europe only (`DELIVERY_COUNTRIES`), so
 * an address it cannot read as one there is refused here, before anything is claimed or saved. Only the five fields
 * are kept: whatever else the browser sent with them is dropped.
 */
export function expressAddress(input: unknown): ShipTo | undefined {
  if (input === undefined || input === null) return undefined;
  const sent = typeof input === "object" && !Array.isArray(input) ? input : {};
  const { name, street, postalCode, city, country } = sent as Record<string, unknown>;
  const address = {
    name: lineOf(name, MAX_NAME),
    street: lineOf(street, MAX_STREET),
    postalCode: postalOf(postalCode, country),
    city: lineOf(city, MAX_NAME),
    country: DELIVERY_COUNTRIES.find((c) => c === country),
  };
  if (!address.name || !address.street || !address.postalCode || !address.city || !address.country)
    throw err(
      400,
      "invalid_delivery_address",
      "The delivery address needs a name, a street, a postal code and a city in a country the store delivers to",
      "$.fulfillment",
      "requires_buyer_input",
    );
  return address as ShipTo;
}
