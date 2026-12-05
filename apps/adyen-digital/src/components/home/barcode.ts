// Spec: knowledge/components/adyen-digital.md
// The number printed small under the pass's barcode (ADR-028): an EAN-13, in the 200 to 299 range
// GS1 keeps for a store's own use, so it names no product. The bars above it are the pass's drawn
// strip (home.css), not an encoding of it. Decoration only; the page never scans or sends it.
// Since 2026-12-05 (owner) the twelve digits are the reader's own date and time to the minute.

/** What the server and the first paint print, before any clock is read: the day the pass went up
    (2026-11-29), then a counter; the check digit follows it. */
export const PASS_NUMBER = "202611290064";

const two = (value: number) => String(value).padStart(2, "0");

/** The twelve digits for a moment on the reader's clock: year, month, day, hour, minute. A year
    from 2000 to 2999 keeps the number in the store range. */
export function passNumberAt(now: Date): string {
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}${two(now.getHours())}${two(now.getMinutes())}`;
}

/** The check digit GS1 defines: weights 1 and 3 from the left, up to the next ten. */
export function checkDigit(twelve: string): number {
  const sum = [...twelve].reduce(
    (total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1),
    0,
  );
  return (10 - (sum % 10)) % 10;
}

/** The thirteen digits printed under the strip: the twelve, then their check digit. */
export function printedDigits(twelve: string): string {
  if (!/^\d{12}$/.test(twelve)) throw new Error("An EAN-13 is printed from twelve digits");
  return `${twelve}${checkDigit(twelve)}`;
}
