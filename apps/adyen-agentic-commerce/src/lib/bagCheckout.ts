// Spec: knowledge/components/adyen-agentic-commerce.md
// The bag's one open checkout. Opening the checkout keeps the bag, so Back shows it again; a
// second Checkout sends the bag's lines to the checkout the browser remembers instead of making
// another; only that checkout's paid order empties the bag.

export type BagLine = { variantId: string; quantity: number };

export type BagCheckoutDeps = {
  remembered(): string | undefined;
  remember(id: string | undefined): void;
  /** True when that checkout took the lines and can still be paid. */
  update(id: string, lines: BagLine[]): Promise<boolean>;
  /** The new checkout's id, or undefined when the store refused. */
  create(lines: BagLine[], email?: string): Promise<string | undefined>;
};

export async function bagCheckout(
  deps: BagCheckoutDeps,
  lines: BagLine[],
  email?: string,
): Promise<string | undefined> {
  // An email names a buyer, which the lines route never sets: that asks for a checkout of its own.
  const known = email ? undefined : deps.remembered();
  if (known && (await deps.update(known, lines))) return known;
  const id = await deps.create(lines, email);
  if (id) deps.remember(id);
  return id;
}

/** A paid checkout empties the bag only when it is the bag's own. */
export const paidBag = (remembered: string | undefined, checkoutId: string): boolean =>
  remembered !== undefined && remembered === checkoutId;
