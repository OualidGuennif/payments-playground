// Spec: knowledge/components/account-bag.md
// The bag an account keeps between visits and browsers. Only that account's session reads or
// writes it; the routes are in account-api.ts.
import { createHash } from "node:crypto";
import { type BagLine, MAX_LINES, MAX_QUANTITY } from "../../lib/bagMerge";
import { MAX_SETTLED, without } from "../../lib/bagSettle";
import { variantById } from "../catalog/catalog";
import { get, put } from "../core/db";
import { isRecord } from "../core/util";

// `settlements`: what each confirmed order took out of this copy, newest last (ADR-033). A
// browser that saves a copy still holding those pieces loses them again here.
export type Settlement = { id: string; lines: BagLine[] };
type Bag = { lines: BagLine[]; settlements?: Settlement[]; updatedAt: string };

// What the browser keeps beside its bag to know whose it is: a digest, so neither the email nor
// the customer id sits in localStorage.
export const ownerTag = (customerId: string): string =>
  createHash("sha256").update(`bag:${customerId}`).digest("base64url").slice(0, 16);

// A piece that left the catalogue since leaves the bag too: the store cannot sell it.
export const accountBag = (customerId: string): BagLine[] =>
  (get<Bag>("bags", customerId)?.lines ?? []).filter((l) => variantById(l.variantId));

/** The lines of a bag to keep, or nothing when any of it is off: a bag is saved whole or not. */
export function parseBag(body: unknown): BagLine[] | undefined {
  const raw = isRecord(body) ? body.lines : undefined;
  if (!Array.isArray(raw) || raw.length > MAX_LINES) return undefined;
  const seen = new Set<string>();
  const lines: BagLine[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) return undefined;
    const { variantId, quantity } = entry;
    if (typeof variantId !== "string" || seen.has(variantId) || !variantById(variantId))
      return undefined;
    if (typeof quantity !== "number" || !Number.isInteger(quantity)) return undefined;
    if (quantity < 1 || quantity > MAX_QUANTITY) return undefined;
    seen.add(variantId);
    lines.push({ variantId, quantity });
  }
  return lines;
}

// The browser names the account it believes it is saving for; another account signed in since
// (in another tab) must not receive that bag.
export const ownerMoved = (customerId: string, body: unknown): boolean =>
  isRecord(body) && body.owner !== undefined && body.owner !== ownerTag(customerId);

export const settlementsOf = (customerId: string): Settlement[] =>
  get<Bag>("bags", customerId)?.settlements ?? [];

export const settledIds = (customerId: string): string[] =>
  settlementsOf(customerId).map((s) => s.id);

/** The settlements a saved copy says it already holds: ids only, or nothing when it says none. */
export function parseSettled(body: unknown): string[] | undefined {
  const raw = isRecord(body) ? body.settled : undefined;
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((id): id is string => typeof id === "string").slice(-MAX_SETTLED);
}

/**
 * Saves a browser's copy. `holds` names the orders that copy already lost its pieces to: any
 * other order the account settled meanwhile takes its pieces out of what is saved. A copy that
 * names none (another bag joining the account's, or an earlier page) is kept as it is.
 */
export function saveAccountBag(customerId: string, lines: BagLine[], holds?: string[]): BagLine[] {
  const settlements = settlementsOf(customerId);
  const kept = holds
    ? settlements
        .filter((s) => !holds.includes(s.id))
        .reduce((bag, s) => without(bag, s.lines), lines)
    : lines;
  put<Bag>("bags", customerId, { lines: kept, settlements, updatedAt: new Date().toISOString() });
  return kept;
}

/** An order's pieces leave the account's copy, once per checkout; says whether this call did it. */
export function settleAccountBag(customerId: string, id: string, gone: BagLine[]): boolean {
  const bag = get<Bag>("bags", customerId);
  const settlements = bag?.settlements ?? [];
  if (settlements.some((s) => s.id === id)) return false;
  put<Bag>("bags", customerId, {
    lines: without(bag?.lines ?? [], gone),
    settlements: [...settlements, { id, lines: gone }].slice(-MAX_SETTLED),
    updatedAt: new Date().toISOString(),
  });
  return true;
}
