// Spec: knowledge/components/ask-agent.md
// The agent's delivery and checkout-sheet tools (spec invariant 23). They act only on a checkout
// this conversation showed, with the store's own methods and places, through the same setDelivery
// the checkout page uses; the sheet itself is the shopper's, who pays there.
import * as commerce from "../commerce/commerce";
import type { Checkout } from "../commerce/model";
import { trace } from "../core/trace";
import {
  ADDRESSES,
  EXPRESS_FEE,
  FREE_SHIPPING_FROM,
  METHODS,
  PICKUP_POINTS,
  type Place,
  parseDelivery,
  placeOf,
  STANDARD_FEE,
} from "../../lib/delivery";
import { money } from "../../lib/money";
import { HOUSE_CLIENT_NAME } from "./house";
import { sessionById } from "./sessions";

const CHECKOUT_ID = /^chk_[\w-]{1,80}$/;

// A place in the store's lists, said without its street: the agent never writes an address, and
// the sheet shows the whole one.
const placeName = (place: Place) => `${place.name}, ${place.postalCode} ${place.city}`;
const placeList = (places: ReadonlyArray<Place>) =>
  places.map((p) => `${p.id} (${placeName(p)})`).join("; ");

// Static, so the tool block stays one cached prefix.
export const PLACE_IDS = `for standard or express, one of the store's addresses: ${placeList(ADDRESSES)}. For pickup, one of its pickup points: ${placeList(PICKUP_POINTS)}.`;

// The checkout the shopper's words may act on: one this conversation showed, in an earlier answer
// or tap (`session.checkouts`) or in this answer (`shownNow`), and no other account's.
export function chatCheckout(
  sessionId: string,
  id: unknown,
  shownNow: string[],
): Checkout | string {
  const session = sessionById(sessionId);
  if (session?.state !== "active") return "No shopper message is in progress.";
  if (typeof id !== "string" || !CHECKOUT_ID.test(id))
    return "Name the checkout by its id (chk_…), from the bag this chat showed.";
  if (!session.checkouts?.includes(id) && !shownNow.includes(id))
    return "This chat has not shown that checkout. Start a checkout from the shopper's bag first.";
  let checkout: Checkout;
  try {
    checkout = commerce.loadCheckout(id, "browser");
  } catch {
    return "This checkout cannot be found.";
  }
  if (checkout.customerId && checkout.customerId !== session.customerId)
    return "This checkout cannot be found.";
  return checkout;
}

const feeText = (fee: number) => (fee ? money(fee) : "free");

// The methods with their timing and fee: for this bag when there is one, else the store's rates.
export function deliveryOptions(checkout?: Checkout): { text: string; prices: number[] } {
  const prices: number[] = [];
  const lines = METHODS.map((m) => {
    if (!checkout) {
      const base = m.id === "express" ? EXPRESS_FEE : m.id === "standard" ? STANDARD_FEE : 0;
      prices.push(base);
      const free = m.id === "standard" ? ` (free from ${money(FREE_SHIPPING_FROM)})` : "";
      return `- ${m.id}: ${m.label}, ${m.timing}, ${feeText(base)}${free}`;
    }
    const p = commerce.price(checkout.lines, { method: m.id, placeId: "" }, checkout.welcomeOffer);
    prices.push(p.fulfillment, p.total);
    return `- ${m.id}: ${m.label}, ${m.timing}, ${feeText(p.fulfillment)}; total ${money(p.total)}`;
  });
  if (!checkout) prices.push(FREE_SHIPPING_FROM);
  const chosen = checkout?.delivery;
  const now = chosen
    ? `Chosen now: ${chosen.method} to ${placeName(placeOf(chosen))}.`
    : checkout
      ? "Chosen now: nothing yet (standard to the first address until the shopper chooses)."
      : "No checkout yet: these are the store's rates.";
  return {
    text: `Delivery options:\n${lines.join("\n")}\n${now}\nPlaces: ${PLACE_IDS}`,
    prices,
  };
}

const STORE_REFUSAL: Record<string, string> = {
  checkout_not_editable: "This checkout can no longer change: it is paid or closed.",
  payment_in_progress: "A payment for this bag is in progress; its delivery cannot change now.",
};

// The shopper's choice, set by the store as from the checkout page, and said back with its total.
export function chooseDelivery(
  checkout: Checkout,
  method: unknown,
  placeId: unknown,
): { checkout: Checkout; text: string; prices: number[] } | string {
  const delivery = parseDelivery({ method, placeId });
  if (!delivery)
    return `Use one of the store's methods (standard, express, pickup) with one of its own places: ${PLACE_IDS} The store delivers nowhere else.`;
  let updated: Checkout;
  try {
    updated = commerce.setDelivery(checkout, delivery);
  } catch (error) {
    if (error instanceof commerce.CommerceError)
      return STORE_REFUSAL[error.msg.code] ?? "The store refused this delivery.";
    throw error;
  }
  trace({
    channel: "mcp",
    actor: HOUSE_CLIENT_NAME,
    method: "POST",
    path: "choose_delivery",
    status: 200,
    ref: updated.id,
    detail: { method: delivery.method, place: delivery.placeId },
  });
  const p = commerce.checkoutPrice(updated);
  const label = METHODS.find((m) => m.id === delivery.method);
  return {
    checkout: updated,
    text: `Delivery set: ${label?.label} (${label?.timing}) to ${placeName(placeOf(delivery))}. Shipping ${feeText(p.fulfillment)}; total ${money(p.total)}. The bag in the chat shows it.`,
    prices: [p.fulfillment, p.subtotal, p.total],
  };
}

// The chat's checkout sheet at its step, or the Pay email form first when the checkout has no
// email, the account's counting as the store counts it (`buyerOf`). A paying, paid or closed
// checkout opens nothing: the sheet must never open again over a payment in flight.
export function sheetPage(checkout: Checkout, step: unknown): { page: string } | string {
  if (checkout.phase !== "open")
    return "This checkout is paid or closed; the bag in the chat shows where it stands.";
  if (commerce.payingNow(checkout))
    return "A payment for this bag is in progress in its sheet; leave it as it is.";
  const at = step === "payment" ? "payment" : "delivery";
  return {
    page: commerce.buyerOf(checkout)?.email
      ? `#velune-pay?checkoutId=${checkout.id}&step=${at}`
      : `#velune-pay-email?checkoutId=${checkout.id}`,
  };
}
