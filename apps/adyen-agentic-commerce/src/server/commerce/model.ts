// Spec: knowledge/components/adyen-agentic-commerce.md
// The records commerce keeps (carts, checkouts, orders, payments), its limits and its error.
import type { Delivery, ShipTo } from "../../lib/delivery";
import { type SeasonId, seasonFor } from "../../lib/seasons";

export type { Delivery, ShipTo } from "../../lib/delivery";
export { FREE_SHIPPING_FROM, STANDARD_FEE as SHIPPING } from "../../lib/delivery";

export type Line = { id: string; variantId: string; quantity: number };
// Where a record was made: the store's pages and /api, or UCP REST and MCP (ADR-015).
export type Channel = "web" | "agent";
export type Buyer = {
  first_name?: string;
  last_name?: string;
  email?: string;
  phone_number?: string;
};
export type Severity =
  | "recoverable"
  | "requires_buyer_input"
  | "requires_buyer_review"
  | "unrecoverable";
export type Message = {
  type: "error" | "info" | "warning";
  code: string;
  content: string;
  severity?: Severity;
  path?: string;
};

// A payment the store's own assistant asks for, set in-process only (protocol.ts handleHouseMcp):
// the total on the shopper's screen for the checkout, or none when it is not known. An outside agent's
// payment carries no such thing.
export type AgreedTotal = { total: number; currency: string };
export type ChatPayment = { agreed?: AgreedTotal };

export type Cart = {
  id: string;
  lines: Line[];
  buyer?: Buyer;
  status: "active" | "canceled";
  clientId?: string;
  customerId?: string;
  // The checkouts whose orders already took their lines out of this cart (ADR-033), newest last.
  settled?: string[];
  createdAt: string;
  updatedAt: string;
};

// The first-order offer a checkout was granted (ADR-020): kept on the checkout, the payment and
// the order, so each prices the same lines the same way.
export type WelcomeOffer = {
  ratePercent: 5;
  seasonId: SeasonId;
  giftVariantId: string;
  giftTitle: string;
};

export function welcomeOfferFor(date: Date = new Date()): WelcomeOffer {
  const season = seasonFor(date);
  return {
    ratePercent: 5,
    seasonId: season.id,
    giftVariantId: season.giftVariantId,
    giftTitle: season.giftTitle,
  };
}

export type Phase = "open" | "complete_in_progress" | "completed" | "canceled";
export type Checkout = {
  id: string;
  cartId?: string;
  lines: Line[];
  buyer?: Buyer;
  phase: Phase;
  channel?: Channel;
  customerId?: string;
  clientId?: string;
  grantId?: string;
  agentName?: string;
  attempts: number;
  lastMessage?: Message;
  orderId?: string;
  // When an agent completed with no instrument: from then on the shopper pays at continue_url.
  handedOverAt?: string;
  // The shopper's Drop-in payment that holds this checkout until `until` (lock.ts).
  paying?: { channel: Channel; reference: string; until: string };
  // How many payment forms, and holds, a browser not signed in to the checkout's account started.
  foreignSessions?: number;
  foreignHolds?: number;
  // The shopper's delivery choice; none means standard to the first address (lib/delivery.ts).
  delivery?: Delivery;
  // The signed-in account whose browser claimed that hold, when it is not the checkout's own
  // account (a guest bag, or another account's): its other payments wait too, until that payment
  // is released or refused or an agent pays instead (lock.ts).
  payerId?: string;
  // Granted by a signed-in claim, for an account with no order yet (checkouts.ts).
  welcomeOffer?: WelcomeOffer;
  // The conversational checkout (conversation.ts): the shopper's own word on how they check out,
  // asked once, and the address they gave for a delivery that ships. That address ships the
  // order of a payment prepared in the conversation; the checkout page shows its own places.
  intent?: "guest" | "account";
  shipTo?: ShipTo;
  // The contact email the address was typed under, if any. Anyone can put an email on a
  // checkout no account holds, so the address follows only the email it came with (ownShipTo).
  shipToEmail?: string;
  // A saved place an account chose in the conversation (lib/delivery.ts ADDRESSES): a delivery
  // that ships goes there, and a typed address replaces it.
  shipToPlace?: string;
  // How many contact or typed-address saves the checkout took: part of its revision, so a value
  // sent again moves the revision as a new one does (conversation.ts).
  edits?: number;
  // The account's bag units this checkout's order may still take (lib/bagSettle.ts): none means
  // every line it holds. Lowered as the account's bag changes; a bag sent again resets it.
  bagUnits?: { variantId: string; quantity: number }[];
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
};

export type OrderLine = { variantId: string; title: string; quantity: number; unitPrice: number };
export type Order = {
  id: string;
  // ECFR and the store's count (lib/orderNumber); none on orders made before it.
  number?: string;
  checkoutId: string;
  lines: OrderLine[];
  subtotal: number;
  fulfillment: number;
  total: number;
  currency: string;
  buyer?: Buyer;
  delivery?: Delivery;
  // The address the paying wallet's sheet gave (Apple Pay); none means the delivery's own place.
  shipTo?: ShipTo;
  discount?: number;
  welcomeOffer?: WelcomeOffer;
  status: "authorised" | "pending";
  // Where the checkout was made; paidBy says who paid it.
  channel?: Channel;
  customerId?: string;
  clientId?: string;
  paidBy: "agent" | "shopper";
  agentName?: string;
  pspReference?: string;
  webhook?: { eventCode: string; success: boolean; at: string };
  // An account's order made from its bag: false until its lines left the account's copy, so a
  // settlement that failed after the order was written is done at the next read of that bag.
  bagSettled?: boolean;
  createdAt: string;
};

export type ExpressWallet = "sheet" | "paypal";

export type PaymentRecord = {
  id: string;
  purpose: "agent" | "shopper" | "card-save";
  channel?: Channel;
  // A card save belongs to the account that started it.
  customerId?: string;
  // "network_token" stays for records made before its retirement (ADR-032); none is made now.
  instrument?: "saved_card" | "network_token";
  lastFour?: string;
  // Which card an agent payment used: the saved card's alias. A resend must use the same one.
  instrumentKey?: string;
  checkoutId?: string;
  reference: string;
  amount: number;
  // The lines this amount was priced from: the order is placed from them, not from the checkout,
  // which stays editable while a Drop-in session is open.
  lines?: Line[];
  // The delivery and the welcome offer that amount was priced with, for the same reason.
  delivery?: Delivery;
  welcomeOffer?: WelcomeOffer;
  // An agent payment's hold on the grant's budget: settled once, by whichever path learns first,
  // on the grant it was made on, whatever grant the checkout names by then.
  reservation?: "held" | "released";
  // When this attempt took its reservation. A resent payment keeps its first `createdAt`, and a
  // budget approved again in between must still get this attempt's reservation back.
  reservedAt?: string;
  grantId?: string;
  // Adyen's answer never came, so the payment may exist: it keeps its reservation, and only such a
  // payment is resent under its key, since Adyen answers a key it already answered (an "Error"
  // result included) with the same answer.
  outcomeUnknown?: boolean;
  sessionId?: string;
  // A session in Adyen's hosted mode (hosted.ts): the page the shopper opens and when it ends.
  hosted?: { url: string; expiresAt: string };
  // An express session: the three wallets only, and the wallet shares the buyer's contact.
  express?: boolean;
  // The hash of the key only the browser that started an express session was given: its claim
  // carries the contact and the delivery address, so a link holder who learns the session's id
  // (the return page's `?ref=`) cannot claim it in the shopper's place (lock.ts).
  claimKeyHash?: string;
  // The delivery address the wallet's sheet gave with its newest claim (lock.ts). It lives here,
  // not on the checkout: a later payment by another way ships to the place its page shows.
  shipTo?: ShipTo;
  // The amount an express session was made payable with (shopper-session.ts): Adyen takes that
  // update once, so a session that is final pays this amount or nothing.
  finalAmount?: number;
  // Whether a browser was given the data that pays this express session, and the wallet that asked:
  // Apple Pay or Google Pay ("sheet"), or PayPal. A failed session stays failed. Records made
  // before this field have none: with a final amount, they count as given.
  payable?: { state: "asking" | "given" | "failed"; wallet: ExpressWallet };
  // PayPal's lightbox (shopper-session.ts): the price without delivery its session was made
  // payable at, then the delivery last sent to Adyen for the PayPal order and the amount with
  // it. PayPal charges that amount, whatever the session was made payable at.
  paypal?: { base: number; method?: "standard" | "express"; amount?: number };
  // A PayPal claim that came without a phone: PayPal shares one only when the merchant's PayPal
  // account asks for it, so this payment's order is placed with the email and the name alone.
  phoneWaived?: boolean;
  resultCode?: string;
  pspReference?: string;
  refusalReason?: string;
  agentName?: string;
  createdAt: string;
  updatedAt: string;
};

/** Whether two bags hold the same variants in the same quantities, in the same order. */
export const sameLines = (a: Line[] | undefined, b: Line[]) =>
  a !== undefined &&
  a.length === b.length &&
  a.every((l, i) => l.variantId === b[i]?.variantId && l.quantity === b[i]?.quantity);

/** Whether this is an agent's payment for this bag and amount that Adyen never answered. */
export const awaitsAnswer = (p: PaymentRecord | undefined, lines: Line[], amount: number) =>
  p?.purpose === "agent" &&
  p.resultCode === "Error" &&
  p.outcomeUnknown === true &&
  p.amount === amount &&
  sameLines(p.lines, lines);

// Records made before v0.4.0 carry no channel: an agent made them when an agent's name or client
// is on them, the shopper's browser otherwise.
export function channelOf(record: {
  channel?: Channel;
  agentName?: string;
  clientId?: string;
  purpose?: string;
}): Channel {
  if (record.channel) return record.channel;
  if (record.purpose) return record.purpose === "agent" ? "agent" : "web";
  return record.agentName || record.clientId ? "agent" : "web";
}

export type CardAlias = {
  alias: string;
  storedPaymentMethodId: string;
  brand: string;
  lastFour: string;
  expiryMonth: string;
  expiryYear: string;
};

export const MAX_LINES = 20;
export const MAX_QUANTITY = 10;
export const CHECKOUT_TTL_MS = 6 * 3600_000;

export class CommerceError extends Error {
  constructor(
    readonly status: number,
    readonly msg: Message,
  ) {
    super(msg.content);
  }
}

export const err = (
  status: number,
  code: string,
  content: string,
  path?: string,
  severity: Severity = "unrecoverable",
) => new CommerceError(status, { type: "error", code, content, severity, path });

export const now = () => new Date().toISOString();

// Long enough for a 3-D Secure challenge; a shopper who walks away frees the checkout after it.
export const PAYING_MS = 15 * 60_000;

/** The Drop-in payment holding this checkout now, if any: an expired hold holds nothing. */
export const payingNow = (checkout: Checkout, at = Date.now()) =>
  checkout.paying && Date.parse(checkout.paying.until) > at ? checkout.paying : undefined;

export const checkoutChanged = () =>
  err(
    409,
    "checkout_changed",
    "This checkout changed since the payment form opened",
    undefined,
    "requires_buyer_review",
  );

export const paymentInProgress = () =>
  err(
    409,
    "payment_in_progress",
    "A payment for this checkout is already in progress",
    undefined,
    "requires_buyer_review",
  );
