// Spec: knowledge/components/adyen-agentic-commerce.md
// The shopper's browser: a Sessions payment for a checkout, and saving a card from the account
// page.
import { config, CURRENCY } from "../core/config";
import type { Customer } from "../accounts/customers";
import { findBy, get, put } from "../core/db";
import { trace } from "../core/trace";
import { newId } from "../core/util";
import * as adyen from "../payments/adyen";
import { DEFAULT_DELIVERY, METHODS, withMethod } from "../../lib/delivery";
import { type Checkout, err, now, type PaymentRecord, payingNow, paymentInProgress } from "./model";
import { price } from "./pricing";
import { forgetCardCache } from "./saved-cards";
import {
  accountBuyer,
  assess,
  buyerOf,
  confirmWelcomeOffer,
  loadCheckout,
  ownShipTo,
  saveCheckout,
} from "./checkouts";
import { expressMethod, hasContact, lacksOnlyEmail, requireGuestDetails } from "./guest";
import { holdAfter, refusalReopens, releasePayment, sameLines, ships } from "./lock";
import { holdMismatch, placePaidOrder } from "./payment";

// Saved cards show in Drop-in only for the checkout's own signed-in account; anyone else, guest or
// another account, pays as a guest. A checkout no account holds yet becomes the payer's.
export async function startShopperSession(
  loaded: Checkout,
  customer?: Customer,
  options: { express?: boolean } = {},
) {
  const express = options.express === true;
  const owner = customer && (!loaded.customerId || loaded.customerId === customer.id);
  // The account that takes it brings its own contact: a guest's is not theirs to read (accountBuyer).
  const checkout =
    owner && !loaded.customerId
      ? {
          ...loaded,
          customerId: customer.id,
          buyer: accountBuyer(loaded, customer),
          shipTo: ownShipTo(loaded, customer),
        }
      : loaded;
  confirmWelcomeOffer(checkout);
  const assessment = assess(checkout, undefined, []);
  // An express session may lack the email: the wallet shares it with the payment.
  if (
    checkout.phase !== "open" ||
    (assessment.status === "incomplete" && !(express && lacksOnlyEmail(assessment))) ||
    assessment.status === "canceled"
  ) {
    throw err(
      409,
      "checkout_not_payable",
      "This checkout cannot be paid now",
      undefined,
      "requires_buyer_input",
    );
  }
  // Another tab's Drop-in holds the checkout: a new session would start a new attempt, so that
  // payment's refusal would read as stale and its retry as a changed bag.
  if (assessment.status === "complete_in_progress") throw paymentInProgress();
  // A guest pays only with a first name, a last name and a phone on the checkout (owner, 2026-12-02).
  if (!express) requireGuestDetails(checkout);
  const attempt = checkout.attempts + 1;
  saveCheckout({ ...checkout, attempts: attempt });
  const reference = `${checkout.id}-s${attempt}`;
  const session = await adyen.createSession({
    amount: assessment.total,
    reference,
    returnUrl: `${config().publicOrigin}/api/return?to=${encodeURIComponent(`/checkout/${checkout.id}`)}&ref=${encodeURIComponent(reference)}`,
    shopperEmail: buyerOf(checkout)?.email ?? (owner ? customer.email : undefined),
    shopperReference: owner ? customer.id : undefined,
    purpose: "order",
    express,
    metadata: { checkoutId: checkout.id, channel: "web" },
  });
  put<PaymentRecord>("payments", reference, {
    id: reference,
    purpose: "shopper",
    channel: "web",
    checkoutId: checkout.id,
    reference,
    amount: assessment.total,
    lines: checkout.lines,
    delivery: checkout.delivery,
    welcomeOffer: checkout.welcomeOffer,
    // An address given in the conversation ships this payment's order too; a wallet's own
    // address replaces it when the wallet claims the checkout.
    shipTo: !express && ships(checkout.delivery) ? checkout.shipTo : undefined,
    sessionId: session.id,
    express: express || undefined,
    createdAt: now(),
    updatedAt: now(),
  });
  trace({
    channel: "adyen",
    actor: "shopper",
    method: "POST",
    path: "/sessions",
    status: 200,
    ref: checkout.id,
    detail: { reference, amount: assessment.total },
  });
  return {
    ...session,
    clientKey: config().adyen.clientKey!,
    amount: assessment.total,
    currency: CURRENCY,
    storedCards: Boolean(owner),
    // Whether the wallet must share an email, a name and a phone before the payment goes on.
    needsContact: !hasContact(checkout),
    // Whether a wallet whose sheet can ask a delivery address should: a pickup point needs none.
    needsAddress: ships(checkout.delivery),
    // What a wallet's sheet may offer when the order ships (Google Pay): standard or express,
    // each at the store's own fee and total, so the sheet never shows a price the store did
    // not give. The claim prices the chosen one again.
    delivery: express && ships(checkout.delivery) ? expressDelivery(checkout) : undefined,
  };
}

function expressDelivery(checkout: Checkout) {
  const current = checkout.delivery ?? DEFAULT_DELIVERY;
  const base = price(checkout.lines, current, checkout.welcomeOffer);
  return {
    method: current.method,
    subtotal: base.subtotal,
    discount: base.discount,
    options: (["standard", "express"] as const).map((id) => {
      const priced = price(checkout.lines, withMethod(current, id), checkout.welcomeOffer);
      return { id, fee: priced.fulfillment, total: priced.total };
    }),
  };
}

// What the bag costs before its delivery: the amount a PayPal order starts at.
function withoutDelivery(checkout: Checkout) {
  const priced = price(checkout.lines, checkout.delivery, checkout.welcomeOffer);
  return priced.total - priced.fulfillment;
}

// Adyen's session data is a few thousand characters; far more is not one.
const MAX_SESSION_DATA = 20000;

const changed = () =>
  err(
    409,
    "checkout_changed",
    "This checkout changed since the payment form opened",
    undefined,
    "requires_buyer_review",
  );

/**
 * An express wallet is about to submit: its session, made not payable, takes its final amount and
 * becomes payable (Adyen's Google Pay express guide, Sessions flow). The amount is the one the
 * store holds for that payment, never one the browser sends: the claim's when the wallet claimed
 * first (Apple Pay, Google Pay), the checkout's own price when it has not yet (PayPal asks before
 * its sheet opens). Adyen takes one update a session, so the amount is kept: the same session asks
 * again only at that amount, and a claim that would change it is refused.
 *
 * PayPal's order for a bag that ships starts at the price without delivery (Adyen's PayPal express
 * guide): Adyen takes an update of that order only as this amount plus the delivery chosen in the
 * lightbox (`updateExpressPayPal`). The browser only says the wallet is PayPal; a session made
 * payable so pays nothing but a PayPal order the store priced, since any other claim is refused.
 */
export async function makeExpressPayable(
  id: string,
  sessionId: unknown,
  sessionData: unknown,
  wallet?: unknown,
) {
  if (
    typeof sessionId !== "string" ||
    typeof sessionData !== "string" ||
    !sessionData ||
    sessionData.length > MAX_SESSION_DATA
  )
    throw err(400, "invalid_request", "sessionId and sessionData are required");
  const checkout = get<Checkout>("checkouts", id);
  const record = checkout
    ? findBy<PaymentRecord>("payments", "sessionId", sessionId).find(
        (p) => p.checkoutId === id && p.express === true,
      )
    : undefined;
  if (!checkout || !record?.sessionId) throw err(404, "not_found", "Unknown express session");
  if (checkout.phase !== "open")
    throw err(409, "checkout_not_payable", "This checkout cannot be paid now");
  if (record.reference !== `${id}-s${checkout.attempts}`) throw changed();
  const held = payingNow(checkout);
  if (held && held.reference !== record.reference) throw paymentInProgress();
  const base =
    wallet === "paypal" && ships(checkout.delivery) ? withoutDelivery(checkout) : undefined;
  if (record.finalAmount !== undefined) {
    if (record.finalAmount !== (base ?? record.amount)) throw changed();
    return { sessionData };
  }
  // No claim has priced this payment yet: the session must still be the checkout as it stands.
  if (
    !held &&
    (record.amount !== price(checkout.lines, checkout.delivery, checkout.welcomeOffer).total ||
      !sameLines(record.lines, checkout.lines))
  )
    throw changed();
  // Kept before Adyen is asked: a claim arriving meanwhile cannot move the amount under the call.
  const amount = base ?? record.amount;
  put("payments", record.id, {
    ...record,
    finalAmount: amount,
    paypal: base === undefined ? undefined : { base },
    updatedAt: now(),
  });
  let payable: string;
  try {
    payable = await adyen.makeSessionPayable(record.sessionId, sessionData, amount);
  } catch (error) {
    const fresh = get<PaymentRecord>("payments", record.id) ?? record;
    put("payments", fresh.id, {
      ...fresh,
      finalAmount: undefined,
      paypal: undefined,
      updatedAt: now(),
    });
    throw error;
  }
  trace({
    channel: "adyen",
    actor: "shopper",
    method: "PATCH",
    path: "/sessions/{id}",
    status: 200,
    ref: checkout.id,
    detail: { reference: record.reference, amount, payable: true },
  });
  return { sessionData: payable };
}

/**
 * PayPal's lightbox opened, or the shopper chose another address or delivery in it: the PayPal
 * order takes the store's own price for the delivery now chosen, and its two delivery methods
 * (Adyen's PayPal express guide, Sessions flow). The browser names a method, never an amount; the
 * method and amount last sent are kept on the payment, and PayPal's claim ships and prices by them.
 */
export async function updateExpressPayPal(
  id: string,
  sessionId: unknown,
  paymentData: unknown,
  method: unknown,
) {
  if (
    typeof sessionId !== "string" ||
    typeof paymentData !== "string" ||
    !paymentData ||
    paymentData.length > MAX_SESSION_DATA
  )
    throw err(400, "invalid_request", "sessionId and paymentData are required");
  const checkout = get<Checkout>("checkouts", id);
  const record = checkout
    ? findBy<PaymentRecord>("payments", "sessionId", sessionId).find(
        (p) => p.checkoutId === id && p.express === true,
      )
    : undefined;
  if (!checkout || !record?.sessionId) throw err(404, "not_found", "Unknown express session");
  if (checkout.phase !== "open")
    throw err(409, "checkout_not_payable", "This checkout cannot be paid now");
  const current = checkout.delivery ?? DEFAULT_DELIVERY;
  if (record.reference !== `${id}-s${checkout.attempts}` || !ships(current)) throw changed();
  const held = payingNow(checkout);
  if (held && held.reference !== record.reference) throw paymentInProgress();
  // The method the lightbox names, else the one it last chose, else the checkout's own.
  const chosen =
    expressMethod(method) ?? record.paypal?.method ?? (current.method as "standard" | "express");
  // Only a PayPal order that started at this bag's price without delivery takes a delivery:
  // Adyen refuses any other sum, and the store asks it nothing for a session made payable
  // otherwise or a bag priced otherwise since.
  const base = record.paypal?.base;
  if (
    base === undefined ||
    record.finalAmount !== base ||
    base !== withoutDelivery(checkout) ||
    !sameLines(record.lines, checkout.lines)
  )
    throw changed();
  const offered = expressDelivery(checkout);
  const option = offered.options.find((o) => o.id === chosen);
  if (!option || option.total !== base + option.fee) throw changed();
  const amount = option.total;
  const updated = await adyen.updatePayPalOrder({
    sessionId: record.sessionId,
    paymentData,
    amount,
    methods: offered.options.map((o) => ({
      id: o.id,
      description: METHODS.find((m) => m.id === o.id)?.label ?? o.id,
      fee: o.fee,
      selected: o.id === chosen,
    })),
  });
  const fresh = get<PaymentRecord>("payments", record.id) ?? record;
  put("payments", fresh.id, {
    ...fresh,
    paypal: { base, method: chosen, amount },
    updatedAt: now(),
  });
  trace({
    channel: "adyen",
    actor: "shopper",
    method: "POST",
    path: "/paypal/updateOrder",
    status: 200,
    ref: checkout.id,
    detail: { reference: record.reference, amount, delivery: chosen },
  });
  return { paymentData: updated, method: chosen };
}

// The session statuses that end a payment without paying; "active" is still under way.
const FAILED = new Set(["refused", "canceled", "expired"]);

export async function finishShopperSession(
  loaded: Checkout,
  sessionId: string,
  sessionResult: string,
) {
  const known = findBy<PaymentRecord>("payments", "sessionId", sessionId).find(
    (p) => p.checkoutId === loaded.id,
  );
  if (!known) throw err(404, "not_found", "Unknown payment session");
  const result = await adyen.sessionResult(sessionId, sessionResult);
  // Re-read after the await: a second result call or the webhook may have placed the order meanwhile.
  const checkout = get<Checkout>("checkouts", loaded.id) ?? loaded;
  const record = get<PaymentRecord>("payments", known.id) ?? known;
  const authorised = result.payments.find((p) => p.resultCode === "Authorised");
  // Adyen never updates the status a session result reports, so once this payment's webhook
  // (Authorised, Refused) or an ended session settled it, an answer naming no authorised payment
  // may be older than that and changes nothing: a page reloaded, or an old result posted again
  // under a new claim, keeps it. Only a refused record yields to a pending payment the answer
  // names that no webhook has settled: a retry in the same form. An "active" answer with no
  // payment says nothing either.
  const settledBy = record.settledBy ?? [];
  const fresh = result.payments.find(
    (p) => p.pspReference !== undefined && !settledBy.includes(p.pspReference),
  );
  const ended =
    record.resultCode === "Authorised" ||
    record.resultCode === "Refused" ||
    FAILED.has(record.resultCode ?? "");
  const settled = !authorised && ended && !(record.resultCode === "Refused" && fresh);
  const silent = result.status === "active" && !result.payments.length;
  put("payments", record.id, {
    ...record,
    ...(settled || silent
      ? {}
      : {
          resultCode: authorised ? "Authorised" : result.status,
          // Never a payment a webhook already settled: its refusal would no longer match.
          pspReference: authorised?.pspReference ?? fresh?.pspReference ?? record.pspReference,
        }),
    updatedAt: now(),
  });
  trace({
    channel: "adyen",
    actor: "shopper",
    method: "GET",
    path: "/sessions/{id}",
    status: 200,
    ref: checkout.id,
    detail: result,
  });
  if (checkout.phase === "completed") return checkout;
  // A held amount mismatch waits for a person: no result turns it into an order or reopens it.
  if (checkout.lastMessage?.code === "amount_mismatch") return loadCheckout(checkout.id, "browser");
  if (result.status === "completed" && authorised) {
    const placed = placePaidOrder(checkout, record, authorised.pspReference, authorised.amount);
    if (typeof placed === "string") holdMismatch(checkout, placed);
  } else if (result.status === "paymentPending" && !settled) {
    // This payment no longer holds the checkout; the form of another tab keeps its own hold.
    const paying = holdAfter(checkout, record);
    saveCheckout({ ...checkout, phase: "complete_in_progress", paying });
  } else if (FAILED.has(result.status) && refusalReopens(checkout, record.reference)) {
    // This attempt's pending payment failed after all: Adyen's answer reopens the checkout as its
    // refusal webhook would, which a local run never receives.
    const paying = checkout.paying?.reference === record.reference ? undefined : checkout.paying;
    saveCheckout({
      ...checkout,
      phase: "open",
      paying,
      // The payer goes with this payment; another tab's form still holding the checkout keeps its own.
      payerId: paying ? checkout.payerId : undefined,
      lastMessage: {
        type: "error",
        code: "payment_refused",
        content: "Adyen refused the payment",
        severity: "requires_buyer_review",
      },
    });
  } else if (
    FAILED.has(result.status) ||
    result.status === "completed" ||
    // A hosted page still open after a refused card keeps its hold: the next card is tried there.
    (result.status === "active" && result.payments.length && !record.hosted)
  ) {
    // The payment ended without paying (or an attempt was refused in a session still open for a
    // retry): it no longer holds the checkout. A session under way with no payment keeps it, and so
    // does a pending answer about a payment already settled: it may be a retry in the same form,
    // which its hold covers until it runs out.
    releasePayment(checkout.id, record.reference);
  }
  return loadCheckout(checkout.id, "browser");
}

export async function startCardSave(customer: Customer) {
  const reference = newId("cardsave");
  const session = await adyen.createSession({
    amount: 0,
    reference,
    returnUrl: `${config().publicOrigin}/api/return?to=${encodeURIComponent("/account")}&ref=${encodeURIComponent(reference)}`,
    purpose: "card-save",
    shopperEmail: customer.email,
    shopperReference: customer.id,
    metadata: { purpose: "card-save", channel: "web" },
  });
  put<PaymentRecord>("payments", reference, {
    id: reference,
    purpose: "card-save",
    channel: "web",
    customerId: customer.id,
    reference,
    amount: 0,
    sessionId: session.id,
    createdAt: now(),
    updatedAt: now(),
  });
  trace({
    channel: "adyen",
    actor: "shopper",
    method: "POST",
    path: "/sessions",
    status: 200,
    ref: reference,
    detail: {
      reference,
      amount: 0,
      storePaymentMethodMode: "enabled",
      recurringProcessingModel: "UnscheduledCardOnFile",
    },
  });
  return { ...session, clientKey: config().adyen.clientKey!, amount: 0, currency: CURRENCY };
}

export function sessionIdForReference(
  reference: string | undefined,
  scope: { customerId?: string; checkoutId?: string },
): string | undefined {
  if (!reference) return undefined;
  const record = get<PaymentRecord>("payments", reference);
  if (!record?.sessionId) return undefined;
  if (scope.customerId !== undefined)
    return record.purpose === "card-save" && record.customerId === scope.customerId
      ? record.sessionId
      : undefined;
  if (scope.checkoutId !== undefined)
    return record.checkoutId === scope.checkoutId ? record.sessionId : undefined;
  return undefined;
}

export async function finishCardSave(customer: Customer, sessionId: string, sessionResult: string) {
  const record = findBy<PaymentRecord>("payments", "sessionId", sessionId).find(
    (p) => p.purpose === "card-save" && p.customerId === customer.id,
  );
  if (!record) throw err(404, "not_found", "Unknown card session");
  const result = await adyen.sessionResult(sessionId, sessionResult);
  put("payments", record.id, {
    ...record,
    resultCode: result.payments[0]?.resultCode ?? result.status,
    pspReference: result.payments[0]?.pspReference,
    updatedAt: now(),
  });
  forgetCardCache(customer.id);
  return result.status;
}
