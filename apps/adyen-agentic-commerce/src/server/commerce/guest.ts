// Spec: knowledge/components/adyen-agentic-commerce.md
// A guest's contact for the delivery (owner, 2026-12-02): a first name, a last name and a phone
// number, required before a guest pays and kept in a guest record, so the store knows a returning
// guest's details without an account. The record is never read back by a typed email alone.
import { createHash } from "node:crypto";
import { findBy, get, put } from "../core/db";
import { type Assessment, buyerOf, saveCheckout, updateCheckout } from "./checkouts";
import { type Buyer, type Checkout, err, now, type PaymentRecord } from "./model";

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

function nameOf(value: unknown): string | undefined {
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

/** What an order needs of its buyer: an email, and a guest's three details. */
export const hasContact = (checkout: Checkout): boolean =>
  Boolean(buyerOf(checkout)?.email) &&
  (Boolean(checkout.customerId) || hasGuestDetails(checkout.buyer));

/** An express session may start on a checkout that lacks nothing but the buyer's email. */
export const lacksOnlyEmail = (assessment: Assessment): boolean =>
  assessment.status === "incomplete" &&
  assessment.messages.length > 0 &&
  assessment.messages.every((m) => m.code === "missing_buyer_email");

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * The contact a wallet shared in an express payment, for the express session that asked. It fills
 * what is missing and never replaces an account's or a contact already given. It is saved past the
 * edit lock on purpose: the wallet shares it while its own payment holds the checkout, and the
 * buyer is no part of what that payment was priced with.
 */
export function setExpressContact(
  checkout: Checkout,
  sessionId: unknown,
  input: Record<string, unknown>,
): Checkout {
  const record =
    typeof sessionId === "string"
      ? findBy<PaymentRecord>("payments", "sessionId", sessionId).find(
          (p) => p.checkoutId === checkout.id && p.express === true,
        )
      : undefined;
  if (!record) throw err(404, "not_found", "Unknown express session");
  if (checkout.phase !== "open")
    throw err(409, "checkout_not_payable", "This checkout cannot be paid now");
  if (hasContact(checkout)) return checkout;
  // A session a newer one replaced shares nothing: its payment cannot go on (the claim refuses
  // it), and its contact would stay on the checkout after it.
  if (record.reference !== `${checkout.id}-s${checkout.attempts}`)
    throw err(
      409,
      "checkout_changed",
      "This checkout changed since the payment form opened",
      undefined,
      "requires_buyer_review",
    );
  const set = buyerOf(checkout)?.email;
  const typed = typeof input.email === "string" ? input.email.trim() : "";
  if (!set && (typed.length > 254 || !EMAIL.test(typed)))
    throw err(400, "invalid_email", "buyer.email is not an email address", "$.buyer.email");
  const details = checkout.customerId ? {} : parseGuestDetails(input);
  return saveCheckout({
    ...checkout,
    buyer: { ...checkout.buyer, ...details, email: set ?? typed },
  });
}
