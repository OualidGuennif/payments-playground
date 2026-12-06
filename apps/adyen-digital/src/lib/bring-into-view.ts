// Spec: knowledge/components/adyen-digital.md
// Where the screen goes when a step ends: to the block that now matters.

/**
 * Scrolls a block to the top of the screen unless it already starts in the upper half or shows
 * whole. On a phone a payment left the screen on the inspector, with the result above it
 * (owner, 2026-12-06); a desktop that already shows the block does not move.
 */
export function bringIntoView(node: Element | null | undefined): void {
  if (!node) return;
  const { top, bottom } = node.getBoundingClientRect();
  const height = globalThis.innerHeight;
  if (top >= 0 && (top < height / 2 || bottom <= height)) return;
  // At once: the page is changing height under it, and a smooth scroll was cut short by the
  // browser holding on to what it showed (scroll anchoring).
  node.scrollIntoView({ block: "start", behavior: "instant" });
}
