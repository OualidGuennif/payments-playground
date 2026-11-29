// Spec: knowledge/components/adyen-digital.md
import { describe, expect, test } from "bun:test";
import { checkDigit, ean13, PASS_NUMBER } from "./barcode.ts";

const modulesOf = (bars: { x: number; width: number }[]) => {
  const row = Array(95).fill("0");
  for (const bar of bars) row.fill("1", bar.x, bar.x + bar.width);
  return row.join("");
};

describe("the pass's EAN-13", () => {
  test("computes GS1's check digit", () => {
    // GS1's own example: 400638133393 takes check digit 1.
    expect(checkDigit("400638133393")).toBe(1);
    expect(ean13(PASS_NUMBER).digits).toBe("2026112900647");
  });

  test("draws GS1's example module for module", () => {
    const { digits, bars } = ean13("400638133393");
    expect(digits).toBe("4006381333931");
    const drawn = modulesOf(bars);
    // A leading 4 sets the left half's parity to LGLLGG: 0 L, 0 G, 6 L, 3 L, 8 G, 1 G.
    const left = ["0001101", "0100111", "0101111", "0111101", "0001001", "0110011"];
    const right = ["1000010", "1000010", "1000010", "1110100", "1000010", "1100110"];
    expect(drawn).toBe(`101${left.join("")}01010${right.join("")}101`);
  });

  test("draws the pass's own number with the right-hand set after the centre guard", () => {
    const drawn = modulesOf(ean13(PASS_NUMBER).bars);
    // 9, 0, 0, 6, 4, 7.
    expect(drawn.slice(50, 92)).toBe(
      ["1110100", "1110010", "1110010", "1010000", "1011100", "1000100"].join(""),
    );
  });

  test("only the guards are marked long", () => {
    const guards = ean13(PASS_NUMBER)
      .bars.filter((bar) => bar.guard)
      .map((bar) => bar.x);
    expect(guards).toEqual([0, 2, 46, 48, 92, 94]);
  });

  test("refuses anything but twelve digits", () => {
    expect(() => ean13("12345")).toThrow();
    expect(() => ean13("20261129006a")).toThrow();
  });
});
