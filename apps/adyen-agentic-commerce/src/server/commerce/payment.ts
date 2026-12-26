// Spec: knowledge/components/adyen-agentic-commerce.md
// Completing a checkout: the payment instrument, the grant's budget, Adyen's answer and the order
// it places.
import { variantById } from "../catalog/catalog";
import { DEFAULT_DELIVERY, type Delivery, type ShipTo } from "../../lib/delivery";
import { orderNumber } from "../../lib/orderNumber";
import { CURRENCY } from "../core/config";
import { customerById } from "../accounts/customers";
import { findBy, get, nextCount, put } from "../core/db";
import { allows, type Auth, chargeGrant, liveAuth } from "../oauth/oauth";
import { trace } from "../core/trace";
import { isRecord, newId } from "../core/util";
import * as adyen from "../payments/adyen";
import { hasContact, rememberGuest } from "./guest";
import {
  awaitsAnswer,
  type ChatPayment,
  type Checkout,
  CommerceError,
  err,
  type Line,
  type Message,
  now,
  type Order,
  type OrderLine,
  type PaymentRecord,
  type WelcomeOffer,
  paymentInProgress,
} from "./model";
import { settleOrder, settles } from "./bag-settle";
import { accountPaying, refusalReopens } from "./lock";
import { price } from "./pricing";
import { savedCards } from "./saved-cards";
import {
  assess,
  buyerOf,
  confirmWelcomeOffer,
  countedOn,
  loadCheckout,
  overLimit,
  saveCheckout,
} from "./checkouts";

function snapshot(lines: Line[]): OrderLine[] {
  return lines.map((l) => {
    const v = variantById(l.variantId)!;
    return { variantId: v.id, title: v.title, quantity: l.quantity, unitPrice: v.price };
  });
}

function placeOrder(
  checkout: Checkout,
  paidBy: Order["paidBy"],
  pspReference: string | undefined,
  status: Order["status"],
  paidLines: Line[],
  delivery: Delivery,
  welcomeOffer: WelcomeOffer | undefined,
  shipTo?: ShipTo,
): Order {
  const p = price(paidLines, delivery, welcomeOffer);
  const order: Order = {
    id: newId("ord"),
    number: orderNumber(nextCount("orders")),
    checkoutId: checkout.id,
    lines: snapshot(paidLines),
    subtotal: p.subtotal,
    discount: p.discount || undefined,
    fulfillment: p.fulfillment,
    total: p.total,
    currency: CURRENCY,
    buyer: buyerOf(checkout),
    delivery,
    // A pickup point is its own address: a wallet's never replaces it.
    shipTo: delivery.method === "pickup" ? undefined : shipTo,
    welcomeOffer,
    status,
    channel: checkout.channel,
    customerId: checkout.customerId,
    clientId: checkout.clientId,
    paidBy,
    agentName: paidBy === "agent" ? checkout.agentName : undefined,
    pspReference,
    // An order made from an account's bag or from a cart takes its lines out of it (ADR-033).
    ...(settles(checkout) ? { bagSettled: false } : {}),
    createdAt: now(),
  };
  put("orders", order.id, order);
  // A guest whose details came with the order (an agent's buyer, a wallet's contact) is kept too.
  rememberGuest(checkout);
  const completed = saveCheckout({
    ...checkout,
    phase: "completed",
    orderId: order.id,
    lastMessage: undefined,
    paying: undefined,
  });
  // The order stands whatever happens here: a settlement that fails is done at the next read of
  // the account's bag or of the cart (settlePending, settlePendingCart).
  try {
    settleOrder(completed, order);
  } catch {
    trace({
      channel: "web",
      actor: "store",
      method: "SETTLE",
      path: "bag",
      status: 500,
      ref: checkout.id,
      detail: { pending: true },
    });
  }
  return get<Order>("orders", order.id) ?? order;
}

/**
 * Gives an agent payment's reservation back, once: the synchronous answer and the webhook can both
 * report a refusal, and only the first gives the budget back. It goes to the grant the payment was
 * reserved on; `grantId` (the checkout's) serves only a record that does not name one.
 */
export function releaseReservation(
  record: PaymentRecord,
  grantId: string | undefined,
): PaymentRecord {
  const fresh = get<PaymentRecord>("payments", record.id) ?? record;
  const grant = fresh.grantId ?? grantId;
  if (fresh.reservation !== "held" || !grant) return fresh;
  chargeGrant(grant, -fresh.amount, fresh.reservedAt ?? fresh.createdAt);
  return put("payments", fresh.id, { ...fresh, reservation: "released", updatedAt: now() });
}

/**
 * Charges an agent payment Adyen authorised after its reservation was given back (a refusal that a
 * success webhook corrects), so the budget counts every payment.
 */
export function holdReservation(record: PaymentRecord, grantId: string | undefined): void {
  const fresh = get<PaymentRecord>("payments", record.id) ?? record;
  const grant = fresh.grantId ?? grantId;
  if (fresh.reservation !== "released" || !grant) return;
  chargeGrant(grant, fresh.amount, fresh.reservedAt ?? fresh.createdAt);
  put("payments", fresh.id, { ...fresh, reservation: "held", updatedAt: now() });
}

/**
 * The order for a payment Adyen authorised, or why none is placed. The lines come from the payment
 * record, and the amount Adyen reports, when it reports one, must be the amount that was sent.
 */
export function placePaidOrder(
  checkout: Checkout,
  record: PaymentRecord,
  pspReference: string | undefined,
  reportedAmount: number | undefined,
): Order | string {
  const lines = record.lines ?? checkout.lines;
  // A record without a delivery (made before any choice, or before delivery choices existed) was
  // priced as the default; never the checkout's choice made after the payment was sent.
  const delivery = (record.lines ? record.delivery : checkout.delivery) ?? DEFAULT_DELIVERY;
  // The offer the amount was priced with, like the delivery: never one granted or lost after.
  const welcomeOffer = record.lines ? record.welcomeOffer : checkout.welcomeOffer;
  if (reportedAmount !== undefined && reportedAmount !== record.amount)
    return `Adyen authorised ${reportedAmount}, the payment was sent for ${record.amount}`;
  // A shopper's order names who it ships to: an express wallet that shared no contact places none.
  if (record.purpose === "shopper" && !hasContact(checkout, record.phoneWaived))
    return "the payment came without the buyer's email, name and phone";
  const total = price(lines, delivery, welcomeOffer).total;
  if (total !== record.amount)
    return `The lines total ${total}, the payment was sent for ${record.amount}`;
  const paidBy = record.purpose === "agent" ? "agent" : "shopper";
  // The address is the paying record's own: only the wallet that gave it ships to it.
  const shipTo = record.lines ? record.shipTo : undefined;
  return placeOrder(
    checkout,
    paidBy,
    pspReference,
    "authorised",
    lines,
    delivery,
    welcomeOffer,
    shipTo,
  );
}

/**
 * No order: the amounts disagree. The checkout is held in progress, so neither the agent nor the
 * shopper can pay it again or edit it, and it says why; nothing reads as paid.
 */
export function holdMismatch(checkout: Checkout, reason: string): void {
  trace({
    channel: "adyen",
    actor: "server",
    method: "POST",
    path: "/payments",
    status: 409,
    ref: checkout.id,
    detail: { amountMismatch: reason },
  });
  saveCheckout({
    ...checkout,
    phase: "complete_in_progress",
    paying: undefined,
    lastMessage: {
      type: "error",
      code: "amount_mismatch",
      content: `No order was placed: ${reason}. Check the payment in the Back Office.`,
      severity: "requires_buyer_review",
    },
  });
}

export type Instrument = { handler: "saved_card"; alias: string };

// ADR-032: the network token an agent could bring is retired. A client that still sends one is
// told so before anything else happens: nothing is charged, no attempt is counted, and no other
// card is used in its place. The credential is never read, kept or echoed.
export const NETWORK_TOKEN_RETIRED =
  "The network_token handler is retired: nothing was charged and the checkout is unchanged. Send no card data. Use the checkout steps (begin_checkout to prepare_payment) and give the shopper the payment page link, or complete with no instrument to hand the shopper continue_url.";
const namesNetworkToken = (instrument: unknown): boolean =>
  isRecord(instrument) &&
  (instrument.handler_id === "network_token" ||
    (isRecord(instrument.credential) && instrument.credential.type === "network_token"));

const unknownInstrument = () =>
  err(
    400,
    "unknown_instrument",
    "Pass one of the instruments listed in checkout.payment.instruments, or none",
    "$.payment.instruments",
  );

// The instrument a complete names: the one marked selected, else the first.
function instrumentsOf(body: Record<string, unknown>): unknown[] {
  const payment = isRecord(body.payment) ? body.payment : undefined;
  return Array.isArray(payment?.instruments) ? payment.instruments : [];
}
function sentInstrument(body: Record<string, unknown>): { sent: unknown } | undefined {
  const instruments = instrumentsOf(body);
  if (!instruments.length) return undefined;
  return { sent: instruments.find((i) => isRecord(i) && i.selected === true) ?? instruments[0] };
}

// Whether a complete names the saved_card handler, with a card the caller may use or not.
export function asksSavedCard(body: Record<string, unknown>): boolean {
  // A body that still carries a network token is answered by its retirement, not by a sign-in.
  if (instrumentsOf(body).some(namesNetworkToken)) return false;
  const sent = sentInstrument(body)?.sent;
  return isRecord(sent) && sent.handler_id === "saved_card";
}

export function chosenInstrument(body: Record<string, unknown>): Instrument | undefined {
  // Only an empty list is "no instrument", which hands the checkout to the shopper; anything sent
  // that names no usable instrument is a 400 and changes nothing.
  // Any instrument of the list, not only the selected one: a body that still carries a token is
  // an old client's, and is never paid with whatever else it names.
  if (instrumentsOf(body).some(namesNetworkToken))
    throw err(
      400,
      "network_token_retired",
      NETWORK_TOKEN_RETIRED,
      "$.payment.instruments",
      "requires_buyer_input",
    );
  const named = sentInstrument(body);
  if (!named) return undefined;
  const chosen = named.sent;
  if (!isRecord(chosen)) throw unknownInstrument();
  if (chosen.handler_id !== undefined && chosen.handler_id !== "saved_card") {
    throw err(
      400,
      "unsupported_handler",
      "Use the saved_card handler",
      "$.payment.instruments[0].handler_id",
    );
  }
  const credential = isRecord(chosen.credential) ? chosen.credential : undefined;
  const alias =
    typeof credential?.token === "string"
      ? credential.token
      : typeof chosen.id === "string"
        ? chosen.id
        : undefined;
  if (!alias) throw unknownInstrument();
  return { handler: "saved_card", alias };
}

// An agent's payment that failed may reopen the checkout only if its claim still stands: while
// the call was in flight a webhook may have placed an order or held an amount mismatch (a Drop-in
// payment that skipped the hold), or refused it and let the shopper's Drop-in claim a newer attempt,
// or Adyen may have left a Drop-in payment pending, which the checkout then waits for.
function stillClaimed(id: string, attempt: number): Checkout | undefined {
  const current = get<Checkout>("checkouts", id);
  return current?.attempts === attempt && refusalReopens(current, `${id}-a${attempt}`)
    ? current
    : undefined;
}

// Adyen's results after which no money moves: refusals, and the shopper's steps, which the store
// shows to no one for an agent's payment. Only these give an agent's reservation back, and a
// success webhook that comes all the same counts it again.
const NOT_PAID = new Set([
  "Refused",
  "Cancelled",
  "Error",
  "RedirectShopper",
  "ChallengeShopper",
  "IdentifyShopper",
]);

// The answer to a chat payment whose total the shopper has not seen. It rides on that answer and is
// never stored, so it cannot stay on a checkout that is paid later.
const TOTAL_CHANGED: Message = {
  type: "error",
  code: "total_changed",
  content:
    "Nothing was charged: the chat has not shown the shopper this checkout as it is now. Show them this total and the card, ask them to open the conversation and look at the bag's total before they answer, and pay only when their next message agrees.",
  severity: "requires_buyer_review",
};

/**
 * `chat` is set in-process for the store's own assistant alone: its saved-card payment goes on only
 * while the total it agreed to is the one computed here. The amount charged is always the latter.
 */
export async function completeCheckout(
  loaded: Checkout,
  body: Record<string, unknown>,
  auth?: Auth,
  chat?: ChatPayment,
): Promise<Checkout> {
  // Checked before anything changes: a bad credential is a 400 and the checkout stays as it was.
  const instrument = chosenInstrument(body);
  const reference = auth ? customerById(auth.grant.customerId)?.id : undefined;
  const canUseCards = auth !== undefined && allows(auth.token.scopes, "ucp:pay");
  const cards = canUseCards ? await savedCards(reference) : [];
  // Re-read after the await: from here to the claim nothing yields, so a parallel complete that
  // claimed the checkout meanwhile is seen and no second payment is sent.
  const checkout = get<Checkout>("checkouts", loaded.id) ?? loaded;
  if (checkout.phase === "completed" || checkout.phase === "complete_in_progress") return checkout;
  if (checkout.phase === "canceled")
    throw err(409, "checkout_canceled", "This checkout was canceled");
  // The grant as it stands now, not as the token found it: a complete on another checkout may have
  // reserved part of the budget during the await above, or the shopper may have revoked it.
  const live = liveAuth(auth);
  if (auth && !live) return checkout;
  // The shopper is paying another checkout of the account (in Drop-in, or through another agent).
  if (live && accountPaying(live.grant.customerId, checkout.id)) throw paymentInProgress();
  confirmWelcomeOffer(checkout);
  const assessment = assess(checkout, live, cards);
  if (assessment.status !== "ready_for_complete") return checkout;
  // No instrument is the agent's third choice: the shopper pays at continue_url, in Drop-in.
  if (!instrument) return saveCheckout({ ...checkout, handedOverAt: now() });
  // The welcome offer is the account's own: an agent pays a checkout carrying it only on that
  // account's grant. Anyone else is refused and the checkout stays as it is, offer included.
  if (checkout.welcomeOffer && live?.grant.customerId !== checkout.customerId)
    throw err(
      409,
      "welcome_offer_account_only",
      "This checkout carries the account's welcome offer: only an agent the account connected may pay it. Complete with no instrument to hand the shopper continue_url.",
      undefined,
      "requires_buyer_input",
    );
  // A saved card is an account's: without its grant, its scope and the card itself there is
  // nothing to pay with.
  const card = cards.find((c) => c.alias === instrument.alias);
  if (!card || !reference || !live) throw unknownInstrument();
  // Compared here, where nothing yields before the claim, so no change slips in between. An
  // unknown total is refused like a different one.
  if (chat && (chat.agreed?.total !== assessment.total || chat.agreed.currency !== CURRENCY))
    return { ...checkout, lastMessage: TOTAL_CHANGED };

  // Claimed and the budget reserved synchronously before the network call, so a parallel complete
  // sees the checkout in progress and the grant already charged; only a refusal gives it back.
  // A retry of a payment Adyen never answered resends it under the same idempotency key, but only
  // while its outcome is unknown and for the same bag and card: a payment a webhook refused since,
  // or another bag or card, is a new attempt, and the earlier payment keeps its own record.
  const lastFour = card.lastFour;
  const instrumentKey = `card:${instrument.alias}`;
  const resent = (p: PaymentRecord | undefined) =>
    awaitsAnswer(p, checkout.lines, assessment.total) && p?.instrumentKey === instrumentKey;
  const recordOf = (n: number) =>
    findBy<PaymentRecord>("payments", "reference", `${checkout.id}-a${n}`)[0];
  // The latest attempt may be the unknown one when a pending Drop-in payment kept the checkout
  // from reopening after the error, so its number was never given back.
  let attempt = resent(recordOf(checkout.attempts)) ? checkout.attempts : checkout.attempts + 1;
  while (recordOf(attempt) && !resent(recordOf(attempt))) attempt += 1;
  const prior = recordOf(attempt);
  // The assessment did not know the card: with another one this is a new payment, which needs its
  // own room beside the unanswered one.
  const over = overLimit(assessment.total, live.grant, prior ? countedOn(prior, live.grant) : 0);
  if (over) throw new CommerceError(409, over);
  // The agent's payment is not the browser's: an earlier Drop-in payer no longer pays this bag.
  const claimed = saveCheckout({
    ...checkout,
    payerId: undefined,
    phase: "complete_in_progress",
    attempts: attempt,
    channel: checkout.channel ?? "agent",
    grantId: live.grant.id,
    agentName: live.grant.clientName,
    clientId: live.token.clientId,
    customerId: live.grant.customerId,
    // A checkout no account held comes without a contact that is not this account's.
    buyer: checkout.customerId ? checkout.buyer : undefined,
    shipTo: checkout.customerId ? checkout.shipTo : undefined,
  });
  // A resent payment is one payment: it leaves the place it held and takes this one.
  if (prior) releaseReservation(prior, undefined);
  chargeGrant(live.grant.id, assessment.total);
  const grantId = live.grant.id;
  const agentName = live.grant.clientName;
  const paymentReference = `${checkout.id}-a${attempt}`;
  const record: PaymentRecord = {
    id: prior?.id ?? newId("pay"),
    purpose: "agent",
    channel: "agent",
    instrument: instrument.handler,
    lastFour,
    instrumentKey,
    checkoutId: checkout.id,
    reference: paymentReference,
    amount: assessment.total,
    lines: checkout.lines,
    delivery: checkout.delivery,
    welcomeOffer: checkout.welcomeOffer,
    reservation: "held",
    reservedAt: now(),
    grantId,
    agentName,
    createdAt: prior?.createdAt ?? now(),
    updatedAt: now(),
  };
  put("payments", record.id, record);
  let result: Awaited<ReturnType<typeof adyen.payWithSavedCard>>;
  try {
    result = await adyen.payWithSavedCard({
      amount: assessment.total,
      reference: paymentReference,
      idempotencyKey: `agent-pay-${paymentReference}`,
      shopperEmail: buyerOf(claimed)?.email,
      metadata: { checkoutId: checkout.id, channel: "agent", agent: agentName.slice(0, 80) },
      storedPaymentMethodId: card.storedPaymentMethodId,
      shopperReference: reference,
    });
  } catch (error) {
    // A success webhook can arrive while the call is in flight and then the call time out: the
    // payment is Authorised and the webhook settled it, so nothing here may undo that.
    if (get<PaymentRecord>("payments", record.id)?.resultCode === "Authorised") {
      return loadCheckout(checkout.id, "browser");
    }
    // Without an answer the payment may exist, so it stays counted until its webhook or a retry
    // under the same key tells. An error that proves it was never made gives the amount back, but
    // not on a resend: it says nothing of the first sending. A refusal webhook that landed during
    // the call stands, so the next complete is a new attempt.
    const fresh = get<PaymentRecord>("payments", record.id) ?? record;
    const refused = fresh.resultCode === "Refused";
    const unknown = !refused && (prior !== undefined || !adyen.neverPaid(error));
    put("payments", record.id, {
      ...(unknown ? fresh : releaseReservation(fresh, grantId)),
      resultCode: refused ? "Refused" : "Error",
      outcomeUnknown: unknown,
      refusalReason: refused ? fresh.refusalReason : (error as Error).message.slice(0, 200),
      updatedAt: now(),
    });
    trace({
      channel: "adyen",
      actor: "server",
      method: "POST",
      path: "/payments",
      status: 502,
      ref: checkout.id,
      detail: { reference: paymentReference, error: (error as Error).message },
    });
    const current = stillClaimed(checkout.id, attempt);
    if (!current) return loadCheckout(checkout.id, "browser");
    return saveCheckout({
      ...current,
      phase: "open",
      attempts: checkout.attempts,
      lastMessage: {
        type: "error",
        code: "payment_unavailable",
        content: unknown
          ? "Adyen did not answer, so the amount stays counted in the agent's limit; retry complete with the same body and a new idempotency-key."
          : "The payment could not be sent; retry complete with the same body and a new idempotency-key.",
        severity: "recoverable",
      },
    });
  }
  // Re-read: a webhook may have settled this payment while the call was in flight, and its
  // answer stands over this one (a pending answer must not make a refused payment pending again).
  const stored = get<PaymentRecord>("payments", record.id) ?? record;
  const answered = put("payments", record.id, {
    ...stored,
    ...result,
    resultCode: stored.resultCode ?? result.resultCode,
    updatedAt: now(),
  });
  trace({
    channel: "adyen",
    actor: "server",
    method: "POST",
    path: "/payments",
    status: 200,
    ref: checkout.id,
    detail: {
      reference: paymentReference,
      amount: assessment.total,
      instrument: instrument.handler,
      lastFour: record.lastFour,
      shopperInteraction: "ContAuth",
      recurringProcessingModel: "UnscheduledCardOnFile",
      ...result,
    },
  });
  // The answer that stands: a webhook's, when one came first.
  const code = answered.resultCode;
  if (code === "Authorised") {
    // The webhook may have placed the order, or held a mismatch, while the call was in flight.
    const current = get<Checkout>("checkouts", checkout.id) ?? claimed;
    if (!current.orderId && current.lastMessage?.code !== "amount_mismatch") {
      holdReservation(answered, grantId);
      const placed = placePaidOrder(current, answered, result.pspReference, undefined);
      if (typeof placed === "string") holdMismatch(current, placed);
    }
    return loadCheckout(checkout.id, "browser");
  }
  // Pending keeps the reservation until the webhook settles it.
  // Answered as it stands now: a webhook may have settled the checkout during the call.
  if (code === "Pending" || code === "Received") return loadCheckout(checkout.id, "browser");
  // A refusal ends this attempt, not the order: the shopper can still pay at continue_url.
  if (code && NOT_PAID.has(code)) releaseReservation(answered, grantId);
  const retry = "The shopper can pay at continue_url.";
  const current = stillClaimed(checkout.id, attempt);
  if (!current) return loadCheckout(checkout.id, "browser");
  return saveCheckout({
    ...current,
    phase: "open",
    lastMessage: {
      type: "error",
      code: "payment_refused",
      content: `Adyen answered ${code}${answered.refusalReason ? ` (${answered.refusalReason})` : ""}. ${retry}`,
      severity: "requires_buyer_review",
    },
  });
}
