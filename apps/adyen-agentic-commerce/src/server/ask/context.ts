// Spec: knowledge/components/ask-agent.md
// Stage 2, deterministic context (spec invariant 5), and the session score (invariant 9). Nothing
// here calls a model: limits, budgets and the mode come from the session's record and the clock.
import { productById, variantById } from "../catalog/catalog";
import type { Checkout, Order } from "../commerce/commerce";
import { isIPv6 } from "node:net";
import { database, get } from "../core/db";
import { orderLabel } from "../../lib/orderNumber";
import type { AskLimits } from "./config";
import { messagesPerMinute } from "./limits";
import {
  type AskSession,
  appendMessage,
  type EndReason,
  START_SCORE,
  type StageVerdict,
  transcript,
} from "./sessions";

export type Mode = "normal" | "strict" | "locked";

// A clean message earns this much back, never above the start.
export const CLEAN_BONUS = 2;
const THRESHOLDS = { normal: 70, strict: 40 };
// Regular shoppers' thresholds drop by this much; nothing else is relaxed for them.
export const REGULAR_RELIEF = 10;

export function modeFor(score: number, regular: boolean): Mode {
  const relief = regular ? REGULAR_RELIEF : 0;
  if (score >= THRESHOLDS.normal - relief) return "normal";
  if (score >= THRESHOLDS.strict - relief) return "strict";
  return "locked";
}

export const applyScore = (score: number, delta: number) =>
  Math.max(0, Math.min(START_SCORE, score + delta));

export type ContextFailure =
  | { kind: "end"; reason: EndReason }
  | { kind: "budget_exhausted" }
  | { kind: "rate_limited"; retryAfter: number };

export type ContextResult =
  | { ok: true; mode: Exclude<Mode, "locked">; verdict: StageVerdict }
  | { ok: false; failure: ContextFailure; verdict: StageVerdict };

const startOfDayUtc = (now: number) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

// One client's share of the day's budget: one address, or one IPv6 /64 (a caller holds a whole
// prefix), never spends more than a quarter of what every visitor shares (F25).
export const CLIENT_SHARE = 0.25;

// The key the Ask limits count a caller by: its address, or for IPv6 the /64 it belongs to.
export function clientKey(address: string): string {
  if (!isIPv6(address)) return address;
  const [head = "", tail] = address.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

// What the sessions of one client (`clientKey`) that were active today cost, in USD.
export function costTodayFor(address: string, now = Date.now()): number {
  const key = clientKey(address);
  const rows = database()
    .query<{ address: string | null; cost: number | null }, { from: number }>(
      `select json_extract(data, '$.address') as address, json_extract(data, '$.costUsd') as cost
       from docs where collection = 'ask_sessions' and json_extract(data, '$.lastAt') >= $from`,
    )
    .all({ from: startOfDayUtc(now) });
  return rows.reduce(
    (sum, row) => sum + (row.address && clientKey(row.address) === key ? (row.cost ?? 0) : 0),
    0,
  );
}

// What every Ask message (and voice minute) cost today, in USD.
export function costToday(now = Date.now()): number {
  const row = database()
    .query<{ total: number | null }, { from: string }>(
      `select sum(json_extract(data, '$.costUsd')) as total from docs
       where collection = 'ask_messages' and created_at >= $from`,
    )
    .get({ from: new Date(startOfDayUtc(now)).toISOString() });
  return row?.total ?? 0;
}

// Voice seconds recorded today, across every session (the day's voice cap, spec invariant 14).
export function voiceSecondsToday(now = Date.now()): number {
  const row = database()
    .query<{ total: number | null }, { from: string }>(
      `select sum(json_extract(data, '$.voiceSeconds')) as total from docs
       where collection = 'ask_messages' and created_at >= $from`,
    )
    .get({ from: new Date(startOfDayUtc(now)).toISOString() });
  return row?.total ?? 0;
}

const fail = (failure: ContextFailure, result: string): ContextResult => ({
  ok: false,
  failure,
  verdict: { stage: "context", result },
});

export function checkContext(input: {
  session: AskSession;
  limits: AskLimits;
  regular: boolean;
  address: string;
  now?: number;
  spentToday?: number;
}): ContextResult {
  const { session, limits } = input;
  const now = input.now ?? Date.now();
  if (session.messages >= limits.maxMessages)
    return fail({ kind: "end", reason: "messages" }, "messages");
  if (session.costUsd >= limits.sessionBudgetUsd)
    return fail({ kind: "end", reason: "budget" }, "session_budget");
  if ((input.spentToday ?? costToday(now)) >= limits.dailyBudgetUsd)
    return fail({ kind: "budget_exhausted" }, "daily_budget");
  if (costTodayFor(input.address, now) >= limits.dailyBudgetUsd * CLIENT_SHARE)
    return fail({ kind: "budget_exhausted" }, "client_budget");
  const retry = messagesPerMinute.hit(`ask:${clientKey(input.address)}`, now);
  if (retry) return fail({ kind: "rate_limited", retryAfter: retry }, "rate_limited");
  const mode = modeFor(session.score, input.regular);
  if (mode === "locked") return fail({ kind: "end", reason: "locked" }, "locked");
  return { ok: true, mode, verdict: { stage: "context", result: mode } };
}

// The store paths a page fact may name; anything else is dropped rather than shown to the model.
export function pageFact(page: unknown): string | undefined {
  if (typeof page !== "string") return undefined;
  return /^\/[a-z0-9/_-]{0,80}$/i.test(page) && !page.includes("//") ? page : undefined;
}

const PRODUCT_PAGE = /^\/products\/([a-z0-9-]{1,64})$/;

// The piece on screen, in the catalogue's words: a product page's id names nothing else.
export function productFact(page: string | undefined): string | undefined {
  const id = page ? PRODUCT_PAGE.exec(page)?.[1] : undefined;
  const product = id ? productById(id) : undefined;
  return product ? `${product.title} (${product.id}), ${product.subtitle}` : undefined;
}

const MAX_BAG_LINES = 20;
const CHECKOUT_PAGE = /^\/checkout\/(chk_[A-Za-z0-9_-]{1,64})$/;

/**
 * The shopper's bag as the store names it: catalogue titles, ids and quantities only. On a checkout
 * page it is that checkout's lines (open, and this account's or no account's); elsewhere the site's
 * bag the browser sent, each line checked against the catalogue. A bag sent with no line is said
 * empty, so the agent does not answer with a bag it remembers; anything else adds nothing.
 */
export function bagFact(
  page: string | undefined,
  bag: unknown,
  customerId: string | undefined,
): string | undefined {
  const onCheckout = page ? CHECKOUT_PAGE.exec(page)?.[1] : undefined;
  let lines: { variantId: string; quantity: number }[] = [];
  if (onCheckout) {
    const checkout = get<Checkout>("checkouts", onCheckout);
    if (checkout?.phase === "open" && (!checkout.customerId || checkout.customerId === customerId))
      lines = checkout.lines;
  } else if (Array.isArray(bag) && bag.length <= MAX_BAG_LINES) {
    lines = bag.filter(
      (l): l is { variantId: string; quantity: number } =>
        typeof l?.variantId === "string" &&
        Number.isInteger(l?.quantity) &&
        l.quantity >= 1 &&
        l.quantity <= 10,
    );
  }
  const named = lines.flatMap((l) => {
    const variant = variantById(l.variantId);
    return variant ? [`${l.quantity} × ${variant.title} (${variant.id})`] : [];
  });
  if (!named.length) return !onCheckout && Array.isArray(bag) && !bag.length ? "empty" : undefined;
  return `${onCheckout ? `checkout ${onCheckout} holds ` : ""}${named.join(", ")}`;
}

const MAX_CHECKOUT_FACTS = 3;
const euros = (minor: number) => `€${(minor / 100).toFixed(2)}`;
const namedLines = (lines: { variantId: string; quantity: number }[]) =>
  lines
    .slice(0, MAX_BAG_LINES)
    .flatMap((l) => {
      const variant = variantById(l.variantId);
      return variant ? [`${l.quantity} × ${variant.title} (${variant.id})`] : [];
    })
    .join(", ");

/**
 * What became of the checkouts this conversation showed, newest first, read from the store at this
 * message: open with its lines, being paid, paid with its order, or cancelled. The agent's own
 * get_order reads an order only for a connected account, so a guest who paid in the chat was told
 * the payment could not be confirmed, and a voiced question got a bag remembered from before the
 * payment (owner, 2026-12-05). Catalogue titles and the store's own ids and amounts only: no buyer
 * detail, and another account's checkout adds nothing. `amounts` are the totals named, which the
 * output filter must know to let the answer say them.
 */
export function checkoutsFact(
  session: Pick<AskSession, "checkouts" | "customerId">,
  now = Date.now(),
): {
  text?: string;
  amounts: number[];
} {
  const amounts: number[] = [];
  const said = (session.checkouts ?? []).slice(0, MAX_CHECKOUT_FACTS).flatMap((id) => {
    const checkout = get<Checkout>("checkouts", id);
    if (!checkout || (checkout.customerId && checkout.customerId !== session.customerId)) return [];
    if (checkout.phase === "canceled") return [`${id} was cancelled`];
    if (checkout.phase === "complete_in_progress") return [`${id}: its payment is in progress`];
    if (checkout.phase === "open") {
      // The shopper's own payment holds the checkout while Adyen's confirmation is awaited.
      if (checkout.paying && Date.parse(checkout.paying.until) > now)
        return [`${id}: a payment is under way, accepted or being checked, not confirmed yet`];
      const lines = namedLines(checkout.lines);
      return [`${id} is open and not paid${lines ? `, holds ${lines}` : ""}`];
    }
    const order = checkout.orderId ? get<Order>("orders", checkout.orderId) : undefined;
    if (!order) return [`${id} is completed`];
    amounts.push(order.total);
    const lines = namedLines(order.lines);
    const payment = order.status === "authorised" ? "payment confirmed" : "payment pending";
    return [
      `${id} is paid: order ${order.id}, ${payment}, total ${euros(order.total)}, placed ${order.createdAt.slice(0, 10)}${lines ? `, with ${lines}` : ""}, and its pieces are no longer in the bag`,
    ];
  });
  return { text: said.length ? said.join(" | ") : undefined, amounts };
}

/**
 * A payment made beside the conversation (a wallet under the bag, the checkout page) reaches its
 * thread as a note, once per order: the chat then says it is paid, and still does after a reload
 * (owner, 2026-12-05). The order's label is the one the store's own answers carry.
 */
export function notePaid(session: AskSession, at: number): void {
  for (const id of (session.checkouts ?? []).slice(0, MAX_CHECKOUT_FACTS)) {
    const checkout = get<Checkout>("checkouts", id);
    if (checkout?.phase !== "completed" || !checkout.orderId) continue;
    if (checkout.customerId && checkout.customerId !== session.customerId) continue;
    const order = get<Order>("orders", checkout.orderId);
    const text = `Payment confirmed · Order ${order ? orderLabel(order) : checkout.orderId.slice(4, 12)}`;
    if (!transcript(session.id).some((m) => m.role === "note" && m.text === text))
      appendMessage(session, { role: "note", text, at });
  }
}
