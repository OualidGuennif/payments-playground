// Spec: knowledge/components/account-bag.md
// The basket after an order (ADR-033): the order's own lines leave the basket its checkout was
// made from when the order is written, with no browser in the loop, so a payment made on a phone
// settles too. The basket is an account's bag (the store's pages) or a UCP cart (an agent). The
// rule is the browser's (lib/bagSettle.ts): no more than the checkout's ledger, the order or the
// basket holds, once per checkout.
import type { BagLine } from "../../lib/bagMerge";
import { lower, MAX_SETTLED, taken } from "../../lib/bagSettle";
import { accountBag, settleAccountBag } from "../accounts/bag";
import { findBy, get, put } from "../core/db";
import { trace } from "../core/trace";
import { type Cart, channelOf, type Checkout, now, type Order } from "./model";

const unitsOf = (lines: { variantId: string; quantity: number }[]): BagLine[] =>
  lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity }));

// The store's own pages make a checkout from the bag; an agent's token names its own lines.
export const fromBag = (checkout: Checkout): boolean =>
  channelOf(checkout) === "web" && Boolean(checkout.customerId);

/** An order of this checkout has a basket to settle: an account's bag, or the cart it came from. */
export const settles = (checkout: Checkout): boolean =>
  fromBag(checkout) || Boolean(checkout.cartId);

// The cart a checkout was made from loses the order's lines, once: an agent that reads the cart
// again, or adds a piece to it, does not find the paid lines in it.
function settleCart(checkout: Checkout, order: Order): BagLine[] | undefined {
  const cart = checkout.cartId ? get<Cart>("carts", checkout.cartId) : undefined;
  if (!cart || (cart.settled ?? []).includes(checkout.id)) return undefined;
  const gone = taken(
    unitsOf(cart.lines),
    checkout.bagUnits ?? unitsOf(checkout.lines),
    unitsOf(order.lines),
  );
  const less = new Map(gone.map((l) => [l.variantId, l.quantity]));
  put<Cart>("carts", cart.id, {
    ...cart,
    lines: cart.lines
      .map((l) => ({ ...l, quantity: l.quantity - (less.get(l.variantId) ?? 0) }))
      .filter((l) => l.quantity > 0),
    settled: [...(cart.settled ?? []), checkout.id].slice(-MAX_SETTLED),
    updatedAt: now(),
  });
  return gone;
}

/** The order's lines leave its basket. Safe to call again: a settled order changes nothing. */
export function settleOrder(checkout: Checkout, order: Order): void {
  if (order.bagSettled !== false) return;
  const fromCart = settleCart(checkout, order);
  let fromAccount: BagLine[] | undefined;
  if (fromBag(checkout) && checkout.customerId) {
    const bag = accountBag(checkout.customerId);
    const gone = taken(bag, checkout.bagUnits ?? unitsOf(checkout.lines), unitsOf(order.lines));
    if (settleAccountBag(checkout.customerId, checkout.id, gone)) fromAccount = gone;
  }
  put<Order>("orders", order.id, {
    ...(get<Order>("orders", order.id) ?? order),
    bagSettled: true,
  });
  for (const [path, gone] of [
    ["cart", fromCart],
    ["bag", fromAccount],
  ] as const)
    if (gone)
      trace({
        channel: channelOf(checkout),
        actor: "store",
        method: "SETTLE",
        path,
        status: 200,
        ref: checkout.id,
        detail: { pieces: gone.reduce((n, l) => n + l.quantity, 0) },
      });
}

/** A cart's orders whose settlement did not finish: done at the next read of that cart. */
export function settlePendingCart(cartId: string): void {
  for (const checkout of findBy<Checkout>("checkouts", "cartId", cartId)) {
    const order = checkout.orderId ? get<Order>("orders", checkout.orderId) : undefined;
    if (order?.bagSettled === false) settleOrder(checkout, order);
  }
}

/** The cart changed: the ledger of each of its checkouts still to be paid follows it down. */
export function lowerCartLedgers(cartId: string, lines: { variantId: string; quantity: number }[]) {
  for (const checkout of findBy<Checkout>("checkouts", "cartId", cartId))
    if (!checkout.orderId && checkout.phase !== "canceled") lowerLedger(checkout, unitsOf(lines));
}

function lowerLedger(checkout: Checkout, basket: BagLine[]): void {
  const before = checkout.bagUnits ?? unitsOf(checkout.lines);
  const after = lower(before, basket);
  const same =
    after.length === before.length &&
    after.every(
      (u, i) => u.variantId === before[i]?.variantId && u.quantity === before[i]?.quantity,
    );
  if (!same) put<Checkout>("checkouts", checkout.id, { ...checkout, bagUnits: after });
}

/** Orders written whose settlement did not finish (a crash between the two writes): done now. */
export function settlePending(customerId: string): void {
  for (const order of findBy<Order>("orders", "customerId", customerId)) {
    if (order.bagSettled !== false) continue;
    const checkout = get<Checkout>("checkouts", order.checkoutId);
    if (checkout) settleOrder(checkout, order);
  }
}

/** The account's bag changed: the ledger of each of its checkouts still to be paid follows it down. */
export function lowerLedgers(customerId: string, bag: BagLine[]): void {
  for (const checkout of findBy<Checkout>("checkouts", "customerId", customerId)) {
    if (!fromBag(checkout) || checkout.orderId || checkout.phase === "canceled") continue;
    lowerLedger(checkout, bag);
  }
}
