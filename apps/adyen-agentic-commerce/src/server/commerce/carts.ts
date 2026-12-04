// Spec: knowledge/components/adyen-agentic-commerce.md
// Carts: create, load for their owner, update and cancel.
import { get, put, removeIdle } from "../core/db";
import type { Auth } from "../oauth/oauth";
import { newId } from "../core/util";
import { lowerCartLedgers, settlePendingCart } from "./bag-settle";
import { type Cart, err, now } from "./model";
import { parseBuyer, parseLines } from "./pricing";

export function createCart(body: Record<string, unknown>, auth?: Auth): Cart {
  const lines = parseLines(body.line_items);
  const cart: Cart = {
    id: newId("cart"),
    lines,
    buyer: parseBuyer(body.buyer),
    status: "active",
    clientId: auth?.token.clientId,
    customerId: auth?.grant.customerId,
    createdAt: now(),
    updatedAt: now(),
  };
  sweep();
  return put("carts", cart.id, cart);
}

// Run when a cart is made, at most once a minute: the collection never grows faster than it is
// cleared, and no timer is needed.
let swept = 0;
function sweep(at = Date.now()) {
  if (at - swept < 60_000) return;
  swept = at;
  removeIdle("carts", new Date(at - GUEST_CART_TTL_MS).toISOString());
}

// A record made through a token is the same client's for the same account, and no one else's.
// One made without a token is open to whoever holds its id, except that once an account took it
// on the site, another account's agent does not reach it.
export function ownedBy(record: { clientId?: string; customerId?: string }, auth?: Auth): boolean {
  if (!record.clientId)
    return !record.customerId || !auth || auth.grant.customerId === record.customerId;
  return record.clientId === auth?.token.clientId && record.customerId === auth.grant.customerId;
}

// A cart made without a token is anyone's to make, so it does not stay for ever: a day after its
// last change it is gone, for its holder as for the sweep (ADR-031, decision 8). A cart made
// through a token belongs to an account and stays.
export const GUEST_CART_TTL_MS = 24 * 3600_000;
const stale = (cart: Cart, at = Date.now()) =>
  !cart.clientId && Date.parse(cart.updatedAt) + GUEST_CART_TTL_MS < at;

export function loadCart(id: string, auth?: Auth): Cart {
  const cart = get<Cart>("carts", id);
  if (!cart || stale(cart) || !ownedBy(cart, auth)) throw err(404, "not_found", "Cart not found");
  // An order written whose settlement did not finish takes its lines out now (ADR-033).
  settlePendingCart(cart.id);
  return get<Cart>("carts", id) ?? cart;
}

export function updateCart(cart: Cart, body: Record<string, unknown>): Cart {
  if (cart.status !== "active") throw err(409, "cart_canceled", "This cart was canceled");
  const lines =
    body.line_items === undefined ? cart.lines : parseLines(body.line_items, cart.lines);
  const saved = put("carts", cart.id, {
    ...cart,
    lines,
    buyer: parseBuyer(body.buyer) ?? cart.buyer,
    updatedAt: now(),
  });
  // A line removed, then added again, is a new one: an order under way no longer takes it.
  lowerCartLedgers(cart.id, lines);
  return saved;
}

export function cancelCart(cart: Cart): Cart {
  return put("carts", cart.id, { ...cart, status: "canceled", updatedAt: now() });
}
