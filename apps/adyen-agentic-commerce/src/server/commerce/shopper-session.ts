// Spec: knowledge/components/adyen-agentic-commerce.md
// The shopper's browser: a Sessions payment for a checkout, and saving a card from the account
// page.
import { config, CURRENCY } from "../core/config";
import type { Customer } from "../accounts/customers";
import { findBy, get, put } from "../core/db";
import { trace } from "../core/trace";
import { newId, secret, sha256 } from "../core/util";
import * as adyen from "../payments/adyen";
import { DEFAULT_DELIVERY, METHODS, withMethod } from "../../lib/delivery";
import {
  type Checkout,
  checkoutChanged,
  err,
  type ExpressWallet,
  now,
  type PaymentRecord,
  payingNow,
  paymentInProgress,
  sameLines,
} from "./model";
import { price } from "./pricing";
import { forgetCardCache } from "./saved-cards";
import {
  accountBuyer,
  assess,
  buyerOf,
  confirmWelcomeOffer,
  ownShipTo,
  saveCheckout,
} from "./checkouts";
import { expressMethod, hasContact, lacksOnlyEmail, requireGuestDetails } from "./guest";
import {
  accountSignInRequired,
  expressPayment,
  FOREIGN_FORMS_MAX,
  releasePayment,
  ships,
} from "./lock";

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
  // Each start retires the open form of whoever paid before (a new attempt): a browser not signed
  // in to the checkout's account starts three at most, or its link alone would keep the account
  // from ever paying it (F46).
  const foreign = Boolean(checkout.customerId) && !owner;
  if (foreign && (checkout.foreignSessions ?? 0) >= FOREIGN_FORMS_MAX)
    throw accountSignInRequired();
  saveCheckout({
    ...checkout,
    attempts: attempt,
    foreignSessions: foreign ? (checkout.foreignSessions ?? 0) + 1 : checkout.foreignSessions,
  });
  const reference = `${checkout.id}-s${attempt}`;
  const claimKey = express ? secret(24) : undefined;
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
    claimKeyHash: claimKey ? sha256(claimKey) : undefined,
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
    // Answered to this request alone, never stored: the express claim must carry it.
    claimKey,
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

/**
 * An express wallet is about to submit: its session, made not payable, takes its final amount and
 * becomes payable (Adyen's Google Pay express guide, Sessions flow). The amount is the one the
 * store holds for that payment, never one the browser sends. Apple Pay and Google Pay ask after
 * their claim, so only while this session holds the checkout. PayPal asks at its click, before its
 * claim: saying so gives no right by itself, it binds the session to PayPal.
 *
 * PayPal's order for a bag that ships starts at the price without delivery (Adyen's PayPal express
 * guide): Adyen takes an update of that order only as this amount plus the delivery chosen in the
 * lightbox (`updateExpressPayPal`).
 *
 * The session is asked for once. The browser gets the data that pays it only if this payment may
 * still go on once Adyen has answered; otherwise the data is kept back and the session is over.
 */
export async function makeExpressPayable(id: string, input: Record<string, unknown>) {
  const { sessionId, sessionData } = input;
  if (
    typeof sessionId !== "string" ||
    typeof sessionData !== "string" ||
    !sessionData ||
    sessionData.length > MAX_SESSION_DATA
  )
    throw err(400, "invalid_request", "sessionId and sessionData are required");
  const { checkout, record } = expressPayment(id, sessionId, input.claimKey);
  if (checkout.phase !== "open")
    throw err(409, "checkout_not_payable", "This checkout cannot be paid now");
  if (record.reference !== `${id}-s${checkout.attempts}`) throw checkoutChanged();
  const held = payingNow(checkout);
  if (held && held.reference !== record.reference) throw paymentInProgress();
  const wallet: ExpressWallet = input.wallet === "paypal" ? "paypal" : "sheet";
  if (wallet === "sheet" && !held) throw checkoutChanged();

  const base =
    wallet === "paypal" && ships(checkout.delivery) ? withoutDelivery(checkout) : undefined;
  const amount = base ?? record.amount;
  const state = record.payable?.state ?? (record.finalAmount === undefined ? undefined : "given");
  if (state === "asking") throw paymentInProgress();
  if (state === "failed") throw checkoutChanged();
  if (state === "given") {
    // The same wallet trying again goes on with the data it has; Adyen is not asked twice.
    const same = (record.payable?.wallet ?? wallet) === wallet && record.finalAmount === amount;
    if (!same) throw checkoutChanged();
    return { sessionData };
  }
  // No claim has priced this payment yet: the session must still be the checkout as it stands.
  if (
    !held &&
    (record.amount !== price(checkout.lines, checkout.delivery, checkout.welcomeOffer).total ||
      !sameLines(record.lines, checkout.lines))
  )
    throw checkoutChanged();
  // Kept before Adyen is asked: a claim arriving meanwhile cannot move the amount under the call.
  // A restart during the call leaves `asking`: nothing more is asked, and the hold ends by itself.
  put("payments", record.id, {
    ...record,
    finalAmount: amount,
    paypal: base === undefined ? undefined : { base },
    payable: { state: "asking", wallet },
    updatedAt: now(),
  });
  let payable: string | undefined;
  let failure: unknown;
  try {
    payable = await adyen.makeSessionPayable(record.sessionId, sessionData, amount);
  } catch (error) {
    failure = error;
  }

  // The hold may have ended during the call, and another payment or attempt begun: both are read
  // again, and what follows is one synchronous step.
  const stands = get<Checkout>("checkouts", id) ?? checkout;
  const fresh = get<PaymentRecord>("payments", record.id) ?? record;
  const holder = payingNow(stands)?.reference;
  const mayPay =
    stands.phase === "open" &&
    record.reference === `${id}-s${stands.attempts}` &&
    (holder === record.reference || (wallet === "paypal" && holder === undefined));
  if (payable !== undefined)
    trace({
      channel: "adyen",
      actor: "shopper",
      method: "PATCH",
      path: "/sessions/{id}",
      status: 200,
      ref: checkout.id,
      detail: { reference: record.reference, amount, payable: true, given: mayPay },
    });
  if (payable !== undefined && mayPay) {
    put("payments", fresh.id, {
      ...fresh,
      payable: { state: "given", wallet },
      updatedAt: now(),
    });
    return { sessionData: payable };
  }
  // After an update, only the data its answer returned pays the session, and no later call returns
  // it again (Adyen TEST, 2027-01-01). No browser has it, so nothing can pay this session whatever
  // Adyen did with the update, and its hold may end.
  put("payments", fresh.id, {
    ...fresh,
    finalAmount: undefined,
    paypal: undefined,
    payable: { state: "failed", wallet },
    updatedAt: now(),
  });
  releasePayment(id, record.reference);
  if (payable === undefined) throw failure;
  throw holder !== undefined && holder !== record.reference
    ? paymentInProgress()
    : checkoutChanged();
}

/**
 * PayPal's lightbox opened, or the shopper chose another address or delivery in it: the PayPal
 * order takes the store's own price for the delivery now chosen, and its two delivery methods
 * (Adyen's PayPal express guide, Sessions flow). The browser names a method, never an amount; the
 * method and amount last sent are kept on the payment, and PayPal's claim ships and prices by them.
 */
export async function updateExpressPayPal(id: string, input: Record<string, unknown>) {
  const { sessionId, paymentData } = input;
  if (
    typeof sessionId !== "string" ||
    typeof paymentData !== "string" ||
    !paymentData ||
    paymentData.length > MAX_SESSION_DATA
  )
    throw err(400, "invalid_request", "sessionId and paymentData are required");
  const { checkout, record } = expressPayment(id, sessionId, input.claimKey);
  if (checkout.phase !== "open")
    throw err(409, "checkout_not_payable", "This checkout cannot be paid now");
  const current = checkout.delivery ?? DEFAULT_DELIVERY;
  if (record.reference !== `${id}-s${checkout.attempts}` || !ships(current))
    throw checkoutChanged();
  const held = payingNow(checkout);
  if (held && held.reference !== record.reference) throw paymentInProgress();
  // The method the lightbox names, else the one it last chose, else the checkout's own.
  const chosen =
    expressMethod(input.method) ??
    record.paypal?.method ??
    (current.method as "standard" | "express");
  // Only a PayPal order that started at this bag's price without delivery takes a delivery:
  // Adyen refuses any other sum, and the store asks it nothing for a session made payable
  // otherwise, or not yet, or a bag priced otherwise since.
  const base = record.paypal?.base;
  if (
    base === undefined ||
    (record.payable && record.payable.state !== "given") ||
    record.finalAmount !== base ||
    base !== withoutDelivery(checkout) ||
    !sameLines(record.lines, checkout.lines)
  )
    throw checkoutChanged();
  const offered = expressDelivery(checkout);
  const option = offered.options.find((o) => o.id === chosen);
  if (!option || option.total !== base + option.fee) throw checkoutChanged();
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

/**
 * The card form finished in the browser. The store asks Adyen nothing about the session (ADR-034)
 * and takes nothing from the browser but the session's id, which must be this account's own card
 * session: the cards are then read again from Adyen's stored payment methods.
 */
export function finishCardSave(customer: Customer, sessionId: string): void {
  const record = findBy<PaymentRecord>("payments", "sessionId", sessionId).find(
    (p) => p.purpose === "card-save" && p.customerId === customer.id,
  );
  if (!record) throw err(404, "not_found", "Unknown card session");
  forgetCardCache(customer.id);
}
