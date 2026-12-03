// Spec: knowledge/components/adyen-agentic-commerce.md
// The shopper's browser: a Sessions payment for a checkout, and saving a card from the account
// page.
import { config, CURRENCY } from "../core/config";
import type { Customer } from "../accounts/customers";
import { findBy, get, put } from "../core/db";
import { trace } from "../core/trace";
import { newId } from "../core/util";
import * as adyen from "../payments/adyen";
import { type Checkout, err, now, type PaymentRecord, paymentInProgress } from "./model";
import { forgetCardCache } from "./saved-cards";
import {
  accountBuyer,
  assess,
  buyerOf,
  confirmWelcomeOffer,
  loadCheckout,
  saveCheckout,
} from "./checkouts";
import { hasContact, lacksOnlyEmail, requireGuestDetails } from "./guest";
import { refusalReopens, releasePayment, ships } from "./lock";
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
      ? { ...loaded, customerId: customer.id, buyer: accountBuyer(loaded, customer) }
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
  };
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
    const paying = checkout.paying?.reference === record.reference ? undefined : checkout.paying;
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
    (result.status === "active" && result.payments.length)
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
