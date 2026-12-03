// Spec: knowledge/components/account-bag.md
// The bag an account keeps between visits and browsers. Only that account's session reads or
// writes it; the routes are in account-api.ts.
import { createHash } from "node:crypto";
import { type BagLine, MAX_LINES, MAX_QUANTITY } from "../../lib/bagMerge";
import { variantById } from "../catalog/catalog";
import { get, put } from "../core/db";
import { isRecord } from "../core/util";

type Bag = { lines: BagLine[]; updatedAt: string };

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

export function saveAccountBag(customerId: string, lines: BagLine[]): BagLine[] {
  put<Bag>("bags", customerId, { lines, updatedAt: new Date().toISOString() });
  return lines;
}
