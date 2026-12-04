// Spec: knowledge/components/account-bag.md
// What a confirmed order takes out of a bag (ADR-033). A checkout made from the bag holds a count
// of bag units per piece, its ledger. Every later change of the bag lowers a count to what the bag
// still holds and never raises it, so a piece removed and added again is a new intention that
// stays. Pure: the browser settles its bag and the server an account's copy with these same rules.
import type { BagLine } from "./bagMerge";

/** A checkout begun from the bag, and the bag units its order may still take. */
export type Held = { id: string; units: BagLine[] };

export const MAX_HELD = 5;
export const MAX_SETTLED = 20;

const counts = (lines: BagLine[]) => new Map(lines.map((l) => [l.variantId, l.quantity]));

/** The ledger after the bag changed: each count falls to what the bag holds, and none rises. */
export function lower(units: BagLine[], bag: BagLine[]): BagLine[] {
  const now = counts(bag);
  return units
    .map((u) => ({
      variantId: u.variantId,
      quantity: Math.min(u.quantity, now.get(u.variantId) ?? 0),
    }))
    .filter((u) => u.quantity > 0);
}

/** What the order takes: per piece, no more than the ledger, the order or the bag holds. */
export function taken(bag: BagLine[], units: BagLine[], order: BagLine[]): BagLine[] {
  const ordered = counts(order);
  return lower(units, bag)
    .map((u) => ({
      variantId: u.variantId,
      quantity: Math.min(u.quantity, ordered.get(u.variantId) ?? 0),
    }))
    .filter((u) => u.quantity > 0);
}

/** The bag without those units; a line left with none goes, every other line stays as it is. */
export function without(bag: BagLine[], gone: BagLine[]): BagLine[] {
  const less = counts(gone);
  return bag
    .map((l) => ({
      variantId: l.variantId,
      quantity: l.quantity - Math.min(l.quantity, less.get(l.variantId) ?? 0),
    }))
    .filter((l) => l.quantity > 0);
}

export const settle = (bag: BagLine[], units: BagLine[], order: BagLine[]): BagLine[] =>
  without(bag, taken(bag, units, order));

/** The ledgers with this checkout's count set, newest last, the oldest dropped past the cap. */
export function holding(held: Held[], id: string, units: BagLine[]): Held[] {
  const plain = units.map((u) => ({ variantId: u.variantId, quantity: u.quantity }));
  return [...held.filter((h) => h.id !== id), { id, units: plain }].slice(-MAX_HELD);
}

export const settledWith = (ids: string[], id: string): string[] =>
  [...ids.filter((known) => known !== id), id].slice(-MAX_SETTLED);
