// Spec: knowledge/components/adyen-agentic-commerce.md
// One payment at a time per checkout, whichever channel pays: the shopper's Drop-in claims the
// checkout before it submits, an agent's complete claims it by moving it to complete_in_progress.
// Each claim reads and writes in one synchronous step (bun:sqlite, one process), so two claims
// never both pass.
import { DEFAULT_DELIVERY, withMethod } from "../../lib/delivery";
import { findBy, get, put } from "../core/db";
import { trace } from "../core/trace";
import { safeEqual, sha256 } from "../core/util";
import {
  type Checkout,
  checkoutChanged,
  type Delivery,
  err,
  type ExpressWallet,
  now,
  PAYING_MS,
  type PaymentRecord,
  paymentInProgress,
  payingNow,
  sameLines,
} from "./model";
import { price } from "./pricing";
import { assess, confirmWelcomeOffer, saveCheckout } from "./checkouts";
import { expressAddress, expressBuyer, expressMethod, lacksOnlyEmail } from "./guest";

// Adyen's answers after which a payment has paid, or may still pay: a webhook's `Authorised`, or
// a /payments answer `Pending` or `Received`. A session's payment has no other answer than its
// webhook (ADR-034).
const MAY_PAY = new Set(["Authorised", "Pending", "Received"]);
export const mayPay = (resultCode: string | undefined) => MAY_PAY.has(resultCode ?? "");

// A browser not signed in to an account's checkout starts at most three payment forms on it and
// holds it at most three times (F46).
export const FOREIGN_FORMS_MAX = 3;
export const accountSignInRequired = () =>
  err(401, "account_sign_in_required", "Sign in to the account this checkout belongs to");

const sameDelivery = (a: Delivery, b: Delivery) => a.method === b.method && a.placeId === b.placeId;

/** Whether an order with this delivery goes to an address, not to a pickup point. */
export const ships = (delivery: Delivery | undefined): boolean =>
  (delivery ?? DEFAULT_DELIVERY).method !== "pickup";

/**
 * Whether the account is paying another checkout now: a Drop-in hold, or an agent's payment sent
 * within the hold's time. One account pays one checkout at a time, whichever channel and bag.
 */
export function accountPaying(customerId: string | undefined, exceptId: string, at = Date.now()) {
  if (!customerId) return false;
  const busy = (c: Checkout) =>
    c.id !== exceptId &&
    (payingNow(c, at) !== undefined ||
      (c.phase === "complete_in_progress" && Date.parse(c.updatedAt) + PAYING_MS > at));
  // The account's own checkouts, and any checkout its browser holds while signed in.
  return (
    findBy<Checkout>("checkouts", "customerId", customerId).some(busy) ||
    findBy<Checkout>("checkouts", "payerId", customerId).some(busy)
  );
}

/**
 * The shopper's Drop-in asks to pay with the session it was given. It may only when the checkout is
 * open, no other payment holds it, and the session was priced from the checkout as it stands: an
 * edit since then (in the Ask panel, by an agent) means the form shows an old bag.
 */
export function claimWebPayment(
  id: string,
  sessionId: string,
  at = Date.now(),
  viewerId?: string,
): Checkout {
  const checkout = get<Checkout>("checkouts", id);
  if (!checkout) throw err(404, "not_found", "Checkout not found");
  // A hosted page's session is no form's: the page holds the checkout by itself (hosted.ts). An
  // express session is claimed with its key alone (claimExpressPayment).
  const record = findBy<PaymentRecord>("payments", "sessionId", sessionId).find(
    (p) => p.checkoutId === id && p.purpose === "shopper" && !p.hosted && !p.express,
  );
  if (!record) throw err(404, "not_found", "Unknown payment session");
  return hold(checkout, record, at, viewerId);
}

/** The checkout held for this payment, or the refusal: the one place a browser's payment takes it. */
function hold(
  checkout: Checkout,
  record: PaymentRecord,
  at: number,
  viewerId: string | undefined,
): Checkout {
  const { id } = checkout;
  const held = payingNow(checkout, at);
  if (
    checkout.phase !== "open" ||
    (held && held.reference !== record.reference) ||
    accountPaying(checkout.customerId, id, at) ||
    (viewerId !== checkout.customerId && accountPaying(viewerId, id, at))
  ) {
    trace({
      channel: "web",
      actor: "shopper",
      method: "POST",
      path: "/api/checkouts/:id/pay-intent",
      status: 409,
      ref: id,
      detail: { refused: "payment_in_progress", phase: checkout.phase },
    });
    throw paymentInProgress();
  }
  // Whoever holds an account's checkout link may pay it, but a browser not signed in to that
  // account starts at most three holds, each ending in its own 15 minutes however often it claims
  // again: the link alone must not keep the account from paying for the checkout's six hours
  // (F46). The account itself, signed in, is never counted. Session starts are capped the same
  // way (shopper-session.ts), since each one retires the account's open form.
  const foreign = Boolean(checkout.customerId) && viewerId !== checkout.customerId;
  if (foreign && !held && (checkout.foreignHolds ?? 0) >= FOREIGN_FORMS_MAX)
    throw accountSignInRequired();
  // A form opened before another checkout of the account was paid still holds a discounted
  // session: the offer is checked again here, the last step before Adyen is asked.
  confirmWelcomeOffer(checkout);
  const assessment = assess({ ...checkout, paying: undefined }, undefined, []);
  // An express payment is claimed with the email its wallet shared, saved once the claim passed.
  const status =
    record.express && lacksOnlyEmail(assessment) ? "ready_for_complete" : assessment.status;
  if (
    record.reference !== `${id}-s${checkout.attempts}` ||
    record.amount !== price(checkout.lines, checkout.delivery, checkout.welcomeOffer).total ||
    !sameLines(record.lines, checkout.lines) ||
    status === "incomplete" ||
    status === "canceled"
  )
    throw checkoutChanged();
  // Another address or pickup point at the same price keeps the form's session; the order then ships
  // where the shopper chose before paying, and the hold below stops any change after this.
  const chosen = checkout.delivery ?? DEFAULT_DELIVERY;
  if (!sameDelivery(record.delivery ?? DEFAULT_DELIVERY, chosen))
    put("payments", record.id, { ...record, delivery: chosen, updatedAt: now() });
  const until = foreign && held ? held.until : new Date(at + PAYING_MS).toISOString();
  const payer = viewerId && viewerId !== checkout.customerId ? viewerId : undefined;
  return saveCheckout({
    ...checkout,
    paying: { channel: "web", reference: record.reference, until },
    foreignHolds: foreign && !held ? (checkout.foreignHolds ?? 0) + 1 : checkout.foreignHolds,
    // The same form claiming again (a retry) keeps the payer its first claim named, or names the
    // shopper who has signed in since.
    payerId: held ? (checkout.payerId ?? payer) : payer,
  });
}

/**
 * An express session's checkout and payment, for the browser that holds the key it was started
 * with. Every route that names an express session gets it here; anyone else names a session the
 * store does not know, so they learn nothing and nothing is written or asked.
 */
export function expressPayment(id: string, sessionId: unknown, claimKey: unknown) {
  const checkout = get<Checkout>("checkouts", id);
  const record =
    checkout && typeof sessionId === "string"
      ? findBy<PaymentRecord>("payments", "sessionId", sessionId).find(
          (p) => p.checkoutId === id && p.express === true,
        )
      : undefined;
  const key = typeof claimKey === "string" ? claimKey : "";
  if (
    !checkout ||
    !record?.sessionId ||
    !record.claimKeyHash ||
    !safeEqual(sha256(key), record.claimKeyHash)
  )
    throw err(404, "not_found", "Unknown express session");
  return { checkout, record: { ...record, sessionId: record.sessionId } };
}

/**
 * An express wallet authorised its payment: the one step between the wallet and the money, for
 * Apple Pay, Google Pay and PayPal alike. The contact it shared is read first, so one the store
 * refuses claims nothing; then the checkout is claimed like any web payment (this session, this
 * bag, this price, no other payment), and only a claim that passed saves the contact. It is one
 * synchronous step, so a wallet that stops earlier (no contact, a closed sheet: PayPal opens its
 * sheet before this) never holds the checkout, and a payment that cannot go on leaves no contact
 * behind. The contact is saved past the edit lock on purpose: the buyer is no part of what the
 * payment was priced with. Apple Pay's and Google Pay's sheets also give the delivery address: it
 * is checked with the contact and kept on the payment's record, on the same terms. Google Pay's
 * sheet lets the shopper choose standard or express as well: that choice becomes the checkout's,
 * and the payment's amount the store's own price for it, but only with a claim that passed; a
 * refused claim leaves the checkout and the record as they were.
 */
export function claimExpressPayment(
  id: string,
  sessionId: unknown,
  input: Record<string, unknown>,
  at = Date.now(),
  viewerId?: string,
): Checkout {
  const { checkout, record } = expressPayment(id, sessionId, input.claimKey);
  if (checkout.phase !== "open")
    throw err(409, "checkout_not_payable", "This checkout cannot be paid now");
  // A session whose payable data was kept back can never pay: it takes no hold.
  if (record.payable?.state === "failed") throw checkoutChanged();
  // What PayPal alone may do follows the wallet that asked for the payable data, never this claim's
  // word. A payable record from before that was kept names no wallet: its claim is taken as it was.
  const claiming: ExpressWallet = input.wallet === "paypal" ? "paypal" : "sheet";
  const unnamed = record.payable === undefined && record.finalAmount !== undefined;
  const wallet = record.payable?.wallet ?? (unnamed ? claiming : "sheet");
  if (claiming !== wallet) throw checkoutChanged();
  const paypal = wallet === "paypal";
  const buyer = expressBuyer(checkout, input, paypal);
  const shipTo = expressAddress(input.address);
  // The wallets were drawn for the session's delivery: a sheet that asked no address cannot pay
  // an order that ships, nor one that asked pay a pickup. A change between the two at the same
  // price (free standard delivery, a pickup point) is a changed checkout: the page draws its
  // wallets again on a new session.
  if (ships(record.delivery) !== ships(checkout.delivery)) throw checkoutChanged();
  // PayPal's lightbox chose through the store (express-paypal): its method is the one the store
  // last sent to Adyen for the PayPal order, never one the browser repeats.
  const chosen = paypal ? record.paypal?.method : expressMethod(input.delivery);
  const current = checkout.delivery ?? DEFAULT_DELIVERY;
  // Only a session still priced as the checkout stands may move: a stale one is left as it is,
  // and the claim below refuses it as a changed checkout.
  const moved =
    chosen !== undefined &&
    ships(current) &&
    chosen !== current.method &&
    record.amount === price(checkout.lines, current, checkout.welcomeOffer).total;
  const delivery = moved ? withMethod(current, chosen) : current;
  const amount = moved
    ? price(checkout.lines, delivery, checkout.welcomeOffer).total
    : record.amount;
  // A session already made payable takes no other amount: the wallets are drawn again. PayPal
  // alone charges the amount of its own order instead, which the store set with that delivery;
  // a session made payable for PayPal (at the price without delivery) so pays nothing else, and
  // nothing before PayPal's lightbox took its delivery from the store.
  const paypalOrder = paypal && record.paypal?.amount === amount;
  if (!paypalOrder && record.finalAmount !== undefined && record.finalAmount !== amount)
    throw checkoutChanged();
  const payment = moved
    ? put("payments", record.id, { ...record, amount, delivery, updatedAt: now() })
    : record;
  const priced = moved ? put("checkouts", checkout.id, { ...checkout, delivery }) : checkout;
  let claimed: Checkout;
  try {
    claimed = hold(priced, payment, at, viewerId);
  } catch (error) {
    // Only what this claim moved goes back: the refusal may have changed the checkout itself (a
    // welcome offer withdrawn is removed as it is refused), and that stays.
    if (moved) {
      const stands = get<Checkout>("checkouts", checkout.id) ?? checkout;
      put("checkouts", checkout.id, { ...stands, delivery: checkout.delivery });
      const kept = get<PaymentRecord>("payments", record.id) ?? record;
      put("payments", record.id, { ...kept, amount: record.amount, delivery: record.delivery });
    }
    throw error;
  }
  // The address of this claim alone: a wallet that gives none (Google Pay, PayPal) after one that
  // did leaves none, and a pickup point is never replaced by one. Read again: the claim may have
  // just written the record's delivery.
  const fresh = get<PaymentRecord>("payments", record.id) ?? record;
  const kept = ships(fresh.delivery) ? shipTo : undefined;
  // A claim that passed without a phone (PayPal) says so on its payment, for the order's check.
  const phoneWaived =
    buyer && !claimed.customerId && !buyer.phone_number ? true : fresh.phoneWaived;
  if (kept || fresh.shipTo || phoneWaived !== fresh.phoneWaived)
    put("payments", fresh.id, { ...fresh, shipTo: kept, phoneWaived, updatedAt: now() });
  return buyer ? saveCheckout({ ...claimed, buyer }) : claimed;
}

/**
 * Whether a payment on this checkout other than this one may still pay it: an agent's call still
 * in flight, or any payment Adyen answered as authorised or pending. The checkout waits for it.
 * An agent's retry after a network error reuses its reference, which Adyen treats as one payment.
 */
export function anotherMayPay(checkout: Checkout, reference: string): boolean {
  return findBy<PaymentRecord>("payments", "checkoutId", checkout.id).some((p) => {
    if (p.reference === reference || p.purpose === "card-save") return false;
    if (p.resultCode === undefined) return p.purpose === "agent";
    return mayPay(p.resultCode);
  });
}

/**
 * Whether a refusal of this payment reopens the checkout: only one in progress, with no order or
 * held amount mismatch, and no other payment that may still pay it, so a checkout reopens only
 * when nothing of it may still be paid, whichever payment fails last.
 */
export function refusalReopens(checkout: Checkout, reference: string): boolean {
  return (
    checkout.phase === "complete_in_progress" &&
    !checkout.orderId &&
    checkout.lastMessage?.code !== "amount_mismatch" &&
    !anotherMayPay(checkout, reference)
  );
}

/**
 * What holds the checkout once this payment was refused or went pending. A form's hold ends with
 * its attempt. A hosted page's stays: the shopper may try another card on that same page until
 * it ends, so no second page is made meanwhile (hosted.ts).
 */
export const holdAfter = (checkout: Checkout, record: PaymentRecord): Checkout["paying"] =>
  checkout.paying?.reference === record.reference && !record.hosted ? undefined : checkout.paying;

/** Frees a checkout held by this payment, and its payer; a hold by another payment stays. */
export function releasePayment(checkoutId: string, reference: string): void {
  const checkout = get<Checkout>("checkouts", checkoutId);
  if (checkout?.paying?.reference === reference)
    saveCheckout({ ...checkout, paying: undefined, payerId: undefined });
}
