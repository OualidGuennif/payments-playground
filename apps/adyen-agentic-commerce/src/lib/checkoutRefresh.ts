// Spec: knowledge/components/agentic-storefront.md
// What a checkout's own page does with a fresh read of that checkout. Its Drop-in session was
// priced from the bag it opened with, and a second AdyenCheckout instance on one page leaves its
// Pay button dead: a moved total or moved lines reload the page. A paid checkout shows no Drop-in,
// so it never reloads. While the chat's express wallets hold this checkout the page waits, since a
// reload under an open wallet would end its Adyen session mid-payment; its next read, once the
// chat lets go, applies these same rules.
type Seen = {
  total: number;
  lines: { variantId: string; quantity: number }[];
  order?: unknown;
};

export const linesKey = (lines: Seen["lines"]) =>
  lines.map((l) => `${l.variantId}×${l.quantity}`).join(",");

export function refreshOf(
  before: Seen,
  next: Seen,
  heldInChat: boolean,
): "wait" | "reload" | "show" {
  if (heldInChat) return "wait";
  const moved = before.total !== next.total || linesKey(before.lines) !== linesKey(next.lines);
  return moved && !next.order ? "reload" : "show";
}
