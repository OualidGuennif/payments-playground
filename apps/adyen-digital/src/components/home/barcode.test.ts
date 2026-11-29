// Spec: knowledge/components/adyen-digital.md
import { describe, expect, test } from "bun:test";
import { checkDigit, PASS_NUMBER, printedDigits } from "./barcode.ts";

describe("the number under the pass's barcode", () => {
  test("computes GS1's check digit", () => {
    // GS1's own example: 400638133393 takes check digit 1.
    expect(checkDigit("400638133393")).toBe(1);
  });

  test("prints the pass's thirteen digits, check digit last", () => {
    expect(printedDigits(PASS_NUMBER)).toBe("2026112900647");
  });

  test("stays in the 200 to 299 range GS1 keeps for a store's own use", () => {
    const prefix = Number(PASS_NUMBER.slice(0, 3));
    expect(prefix).toBeGreaterThanOrEqual(200);
    expect(prefix).toBeLessThanOrEqual(299);
  });

  test("refuses anything but twelve digits", () => {
    expect(() => printedDigits("12345")).toThrow();
    expect(() => printedDigits("20261129006a")).toThrow();
  });
});
