// Spec: knowledge/components/adyen-digital.md
// The pass's barcode (ADR-028): an EAN-13 drawn from its digits, so its bars read like a real one.
// The number sits in the 200 to 299 range, which GS1 keeps for a store's own use: it names no
// product. Decoration only; the page never scans or sends it.

/** The day the pass went up (2026-11-29), then a counter; `ean13` adds the check digit. */
export const PASS_NUMBER = "202611290064";

/** Left-hand codes with odd parity, digit by digit; the other two sets are derived from them. */
const L_CODES = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
];
const invert = (bits: string) => [...bits].map((bit) => (bit === "1" ? "0" : "1")).join("");
const R_CODES = L_CODES.map(invert);
const G_CODES = R_CODES.map((bits) => [...bits].reverse().join(""));

/** Which left-hand digits use the even-parity set, by the first digit, which has no bars. */
const PARITY = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
];

/** The check digit GS1 defines: weights 1 and 3 from the left, up to the next ten. */
export function checkDigit(twelve: string): number {
  const sum = [...twelve].reduce(
    (total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1),
    0,
  );
  return (10 - (sum % 10)) % 10;
}

export type Bar = { x: number; width: number; guard: boolean };

/** The thirteen digits and the bars, in modules from the start guard (95 modules in all). */
export function ean13(twelve: string): { digits: string; bars: Bar[] } {
  if (!/^\d{12}$/.test(twelve)) throw new Error("An EAN-13 is drawn from twelve digits");
  const digits = `${twelve}${checkDigit(twelve)}`;
  const first = Number(digits[0]);
  const left = [...digits.slice(1, 7)]
    .map((digit, index) => (PARITY[first][index] === "L" ? L_CODES : G_CODES)[Number(digit)])
    .join("");
  const right = [...digits.slice(7)].map((digit) => R_CODES[Number(digit)]).join("");
  // Guards are marked so they can be drawn longer, as on a printed code.
  const modules = [
    ["101", true],
    [left, false],
    ["01010", true],
    [right, false],
    ["101", true],
  ] as const;
  const bars: Bar[] = [];
  let x = 0;
  for (const [bits, guard] of modules) {
    for (const bit of bits) {
      const last = bars.at(-1);
      if (bit === "1") {
        if (last && last.x + last.width === x && last.guard === guard) last.width += 1;
        else bars.push({ x, width: 1, guard });
      }
      x += 1;
    }
  }
  return { digits, bars };
}
