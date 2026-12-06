// Spec: knowledge/components/adyen-agentic-commerce.md
// The number a shopper reads: "ECFR" then the store's count of orders, ECFR000000001 first (owner,
// 2026-12-06). It names the order and opens nothing: the order's link keeps its random id, so a
// counted number cannot be walked to read other shoppers' orders.
export const ORDER_PREFIX = "ECFR";
const DIGITS = 9;

export function orderNumber(count: number): string {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error(`Not an order count: ${count}`);
  return `${ORDER_PREFIX}${String(count).padStart(DIGITS, "0")}`;
}

// The receipt's barcode: a drawing made from the number's characters, the same bars for the same
// number. It is decoration, not a code a scanner reads; the number is printed under it.
export function barcode(text: string): { bars: { x: number; w: number }[]; width: number } {
  const bars: { x: number; w: number }[] = [];
  let x = 0;
  for (const ch of `*${text}*`) {
    const c = ch.charCodeAt(0);
    for (let bit = 0; bit < 4; bit++) {
      const w = ((c >> bit) & 1) + 1;
      bars.push({ x, w });
      x += w + ((c >> (bit + 3)) & 1) + 1;
    }
    x += 1;
  }
  return { bars, width: x };
}

// Orders made before the count kept the eight characters their pages always showed.
export function orderLabel(order: { id: string; number?: string }): string {
  return order.number ?? order.id.slice(4, 12);
}
