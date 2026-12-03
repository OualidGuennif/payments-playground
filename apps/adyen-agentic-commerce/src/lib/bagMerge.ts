// Spec: knowledge/components/account-bag.md
// How a signed-in shopper's two bags meet: the one the account kept and the one in this browser.
// Pure, so the page, its tests and the server agree on the same rules.

export type BagLine = { variantId: string; quantity: number };

export const MAX_LINES = 20;
export const MAX_QUANTITY = 10;

const pieces = (lines: BagLine[]) => new Map(lines.map((l) => [l.variantId, l.quantity]));

/** The same pieces in the same quantities, whatever their order. */
export function sameBag(a: BagLine[], b: BagLine[]): boolean {
  const left = pieces(a);
  const right = pieces(b);
  return left.size === right.size && [...left].every(([id, n]) => right.get(id) === n);
}

/** Keep both: the new bag's lines first, a same piece added up, within the bag's caps. */
export function mergeBags(fresh: BagLine[], kept: BagLine[]): BagLine[] {
  const merged = new Map<string, number>();
  for (const line of [...fresh, ...kept])
    merged.set(
      line.variantId,
      Math.min(MAX_QUANTITY, (merged.get(line.variantId) ?? 0) + line.quantity),
    );
  return [...merged].slice(0, MAX_LINES).map(([variantId, quantity]) => ({ variantId, quantity }));
}

// save: the browser's bag becomes the account's. take: the account's fills the browser. none:
// they already agree. ask: both hold pieces and differ, so the shopper decides.
export type Joining = "save" | "take" | "none" | "ask";

export function joining(account: BagLine[], browser: BagLine[]): Joining {
  if (!account.length) return "save";
  if (!browser.length) return "take";
  return sameBag(account, browser) ? "none" : "ask";
}

export const count = (lines: BagLine[]) => lines.reduce((n, l) => n + l.quantity, 0);
