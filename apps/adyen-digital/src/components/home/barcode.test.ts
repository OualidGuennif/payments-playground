// Spec: knowledge/components/adyen-digital.md
import { describe, expect, test } from "bun:test";
import { checkDigit, PASS_NUMBER, printedGroups } from "./barcode.ts";

describe("the number under the pass's barcode", () => {
  test("computes GS1's check digit", () => {
    // GS1's own example: 400638133393 takes check digit 1.
    expect(checkDigit("400638133393")).toBe(1);
  });

  test("prints the pass's number as an EAN-13 does, with its check digit", () => {
    expect(printedGroups(PASS_NUMBER)).toEqual(["2", "026112", "900647"]);
    expect(PASS_NUMBER.startsWith("2")).toBe(true);
  });

  test("refuses anything but twelve digits", () => {
    expect(() => printedGroups("12345")).toThrow();
    expect(() => printedGroups("20261129006a")).toThrow();
  });
});
