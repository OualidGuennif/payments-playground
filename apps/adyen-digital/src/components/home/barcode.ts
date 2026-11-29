// Spec: knowledge/components/adyen-digital.md
// The number printed small under the pass's barcode (ADR-028): an EAN-13, in the 200 to 299 range
// GS1 keeps for a store's own use, so it names no product. The bars above it are the pass's drawn
// strip (home.css), not an encoding of it. Decoration only; the page never scans or sends it.

/** The day the pass went up (2026-11-29), then a counter; the check digit follows it. */
export const PASS_NUMBER = "202611290064";

/** The check digit GS1 defines: weights 1 and 3 from the left, up to the next ten. */
export function checkDigit(twelve: string): number {
  const sum = [...twelve].reduce(
    (total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1),
    0,
  );
  return (10 - (sum % 10)) % 10;
}

/** The thirteen digits as an EAN-13 prints them: the first apart, then two groups of six. */
export function printedGroups(twelve: string): [string, string, string] {
  if (!/^\d{12}$/.test(twelve)) throw new Error("An EAN-13 is printed from twelve digits");
  const digits = `${twelve}${checkDigit(twelve)}`;
  return [digits.slice(0, 1), digits.slice(1, 7), digits.slice(7)];
}
