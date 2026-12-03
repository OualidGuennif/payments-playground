// Spec: knowledge/components/conversational-checkout.md
// The conversational checkout's payment page: an Adyen session in hosted mode, whose `url` the
// shopper opens in any browser. Preparing it charges nothing. It holds the checkout the way the
// checkout page's form does (lock.ts), from before Adyen is asked until the page can no longer
// pay, so one checkout never has two pages that may both be paid.
import { DEFAULT_DELIVERY, placeOf } from "../../lib/delivery";
import { config } from "../core/config";
import { findBy, get, put } from "../core/db";
import { trace } from "../core/trace";
import * as adyen from "../payments/adyen";
import { assess, buyerOf, confirmWelcomeOffer, saveCheckout } from "./checkouts";
import { requireGuestDetails } from "./guest";
import { accountPaying, releasePayment, ships } from "./lock";
import {
  channelOf,
  type Checkout,
  err,
  now,
  type PaymentRecord,
  payingNow,
  paymentInProgress,
  type ShipTo,
} from "./model";
import { finishShopperSession } from "./shopper-session";

// How long the page takes a payment, and how long after that the checkout still waits for one
// started in its last minute (a 3-D Secure challenge) before another page may be made.
export const LINK_MS = 20 * 60_000;
export const GRACE_MS = 5 * 60_000;

/** The page that waits for the shopper now, if this checkout has one that can still be paid. */
export function hostedLink(
  checkout: Checkout,
  at = Date.now(),
): { url: string; expiresAt: string } | undefined {
  const held = checkout.phase === "open" ? payingNow(checkout, at) : undefined;
  const hosted = held ? get<PaymentRecord>("payments", held.reference)?.hosted : undefined;
  return hosted && Date.parse(hosted.expiresAt) > at ? hosted : undefined;
}

/**
 * Makes the payment page for a checkout that lacks nothing. The checkout is held first, in the
 * same synchronous step as the checks, so a second call meanwhile finds it held and makes no
 * second page; a page Adyen did not make frees it again. The session names no account: whoever
 * opens the link pays with their own means, and the page shows and stores no saved card.
 */
// Adyen takes the house number apart from the street: a number that opens or ends the line is
// it, and a line with none goes whole with "N/A" for the number.
export function billingOf(shipTo: Omit<ShipTo, "name">): adyen.BillingAddress {
  const line = shipTo.street.trim();
  const lead = /^(\d+\s?(?:bis|ter|[a-z])?)[\s,]+(.+)$/i.exec(line);
  const trail = lead ? null : /^(.+?)[\s,]+(\d+\s?[a-z]?)$/i.exec(line);
  const [houseNumberOrName, street] = lead
    ? [lead[1]!, lead[2]!]
    : trail
      ? [trail[2]!, trail[1]!]
      : ["N/A", line];
  return {
    street,
    houseNumberOrName,
    postalCode: shipTo.postalCode,
    city: shipTo.city,
    country: shipTo.country,
  };
}

export async function prepareHostedPayment(loaded: Checkout, at = Date.now()): Promise<Checkout> {
  confirmWelcomeOffer(loaded);
  if (loaded.phase !== "open" || payingNow(loaded, at)) throw paymentInProgress();
  if (accountPaying(loaded.customerId, loaded.id, at)) throw paymentInProgress();
  requireGuestDetails(loaded);
  const assessment = assess(loaded, undefined, []);
  if (assessment.status === "incomplete" || assessment.status === "canceled")
    throw err(
      409,
      "checkout_not_payable",
      "This checkout cannot be paid now",
      undefined,
      "requires_buyer_input",
    );
  const attempt = loaded.attempts + 1;
  const reference = `${loaded.id}-s${attempt}`;
  const expiresAt = new Date(at + LINK_MS);
  const held = saveCheckout({
    ...loaded,
    attempts: attempt,
    paying: {
      channel: "web",
      reference,
      until: new Date(at + LINK_MS + GRACE_MS).toISOString(),
    },
    payerId: undefined,
    lastMessage: undefined,
  });
  let session: Awaited<ReturnType<typeof adyen.createSession>>;
  try {
    session = await adyen.createSession({
      amount: assessment.total,
      reference,
      // Adyen adds sessionId and sessionResult: the route asks Adyen what they are worth.
      returnUrl: `${config().publicOrigin}/api/checkouts/${loaded.id}/paid`,
      shopperEmail: buyerOf(held)?.email,
      purpose: "order",
      hosted: { expiresAt },
      // An account's checkout names the account: its page offers to save the card, on the
      // shopper's consent (owner, 2026-12-04). A guest's names no one and stores nothing.
      shopperReference: held.customerId,
      // Adyen's page asks for no address: the request carries the one the order goes to, the
      // shopper's own or the pickup point's (owner, 2026-12-04).
      billingAddress: billingOf(
        ships(held.delivery) && held.shipTo
          ? held.shipTo
          : { ...placeOf(held.delivery ?? DEFAULT_DELIVERY), country: "FR" },
      ),
      metadata: { checkoutId: loaded.id, channel: channelOf(loaded) },
    });
    if (!session.url) throw new Error("Adyen returned no page for the hosted session");
  } catch (error) {
    releasePayment(loaded.id, reference);
    trace({
      channel: "adyen",
      actor: "shopper",
      method: "POST",
      path: "/sessions",
      status: 502,
      ref: loaded.id,
      detail: { reference, mode: "hosted", error: (error as Error).message.slice(0, 200) },
    });
    throw err(
      502,
      "payments_unavailable",
      "The payment page could not be prepared: try again",
      undefined,
      "recoverable",
    );
  }
  // Adyen's own end for the page when it is earlier than the one asked for.
  const answered = session.expiresAt ? Date.parse(session.expiresAt) : Number.NaN;
  const ends = Number.isFinite(answered) && answered < expiresAt.getTime() ? answered : expiresAt;
  put<PaymentRecord>("payments", reference, {
    id: reference,
    purpose: "shopper",
    channel: "web",
    checkoutId: loaded.id,
    reference,
    amount: assessment.total,
    lines: held.lines,
    delivery: held.delivery,
    welcomeOffer: held.welcomeOffer,
    // The address typed in the conversation ships this payment's order; a pickup point takes none.
    shipTo: ships(held.delivery) ? held.shipTo : undefined,
    sessionId: session.id,
    hosted: { url: session.url, expiresAt: new Date(ends).toISOString() },
    createdAt: now(),
    updatedAt: now(),
  });
  trace({
    channel: "adyen",
    actor: "shopper",
    method: "POST",
    path: "/sessions",
    status: 200,
    ref: loaded.id,
    detail: { reference, amount: assessment.total, mode: "hosted" },
  });
  return get<Checkout>("checkouts", loaded.id) ?? held;
}

/**
 * Adyen sent the shopper back from its page. The two parameters prove nothing by themselves: the
 * store asks Adyen for that session's result and acts on Adyen's answer alone. Anything that does
 * not name this checkout's own hosted session changes nothing, and neither does an answer Adyen
 * does not give: the webhook settles the payment then.
 */
export async function finishHostedReturn(
  id: string,
  sessionId: unknown,
  sessionResult: unknown,
): Promise<void> {
  if (typeof sessionId !== "string" || typeof sessionResult !== "string") return;
  if (!sessionId || !sessionResult || sessionId.length > 64 || sessionResult.length > 8192) return;
  const checkout = get<Checkout>("checkouts", id);
  const record = checkout
    ? findBy<PaymentRecord>("payments", "sessionId", sessionId).find(
        (p) => p.checkoutId === id && p.hosted !== undefined,
      )
    : undefined;
  if (!checkout || !record) return;
  try {
    await finishShopperSession(checkout, sessionId, sessionResult);
  } catch {
    trace({
      channel: "adyen",
      actor: "shopper",
      method: "GET",
      path: "/sessions/{id}",
      status: 502,
      ref: id,
      detail: { reference: record.reference, unconfirmed: true },
    });
  }
}
