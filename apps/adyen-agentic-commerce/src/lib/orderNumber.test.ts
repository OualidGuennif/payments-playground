// Spec: knowledge/components/adyen-agentic-commerce.md
import { describe, expect, test } from "bun:test";
import { barcode, orderLabel, orderNumber } from "./orderNumber";

describe("order numbers", () => {
  test("ECFR and the count on nine digits, the first order ECFR000000001", () => {
    expect(orderNumber(1)).toBe("ECFR000000001");
    expect(orderNumber(42)).toBe("ECFR000000042");
    expect(orderNumber(999_999_999)).toBe("ECFR999999999");
  });

  test("a count that is not a positive whole number is refused", () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(() => orderNumber(bad)).toThrow();
  });

  test("an order shows its number, an older one the eight characters it always showed", () => {
    expect(orderLabel({ id: "ord_UMXfgPGzAbCd", number: "ECFR000000007" })).toBe("ECFR000000007");
    expect(orderLabel({ id: "ord_UMXfgPGzAbCd" })).toBe("UMXfgPGz");
  });
});

describe("the receipt's barcode", () => {
  test("the same number draws the same bars, another number other bars", () => {
    expect(barcode("ECFR000000001")).toEqual(barcode("ECFR000000001"));
    expect(barcode("ECFR000000002").bars).not.toEqual(barcode("ECFR000000001").bars);
  });

  test("bars never overlap and stay inside the drawing", () => {
    const { bars, width } = barcode("ECFR000000001");
    for (let i = 1; i < bars.length; i++)
      expect(bars[i]!.x).toBeGreaterThan(bars[i - 1]!.x + bars[i - 1]!.w);
    const last = bars.at(-1)!;
    expect(last.x + last.w).toBeLessThanOrEqual(width);
  });
});
