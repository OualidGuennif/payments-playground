// Spec: knowledge/components/adyen-digital.md
import { describe, expect, test } from "bun:test";
import { PAYMENT_METHOD_CAPABILITIES } from "@suite/platform/lifecycle.ts";
import {
  immediateByDesign,
  immediateOnThisAccount,
  listInWords,
  METHOD_NAMES,
  STORY_STEPS,
} from "./story.ts";

describe("payment story", () => {
  test("every method of the capability table has a display name, and no name is left over", () => {
    expect(Object.keys(METHOD_NAMES).sort()).toEqual(
      Object.values(PAYMENT_METHOD_CAPABILITIES)
        .map((method) => method.paymentMethod)
        .sort(),
    );
  });

  test("the methods captured at once by design are exactly those without separate capture", () => {
    const expected = Object.values(PAYMENT_METHOD_CAPABILITIES)
      .filter((method) => !method.separateCapture)
      .map((method) => METHOD_NAMES[method.paymentMethod]);
    expect(immediateByDesign(PAYMENT_METHOD_CAPABILITIES)).toEqual(expected);
    expect(immediateByDesign(PAYMENT_METHOD_CAPABILITIES)).toContain("MB WAY");
    expect(immediateByDesign(PAYMENT_METHOD_CAPABILITIES)).not.toContain("Cards");
  });

  test("the account's own immediate captures are methods that could wait but do not here", () => {
    for (const name of immediateOnThisAccount(PAYMENT_METHOD_CAPABILITIES)) {
      const method = Object.values(PAYMENT_METHOD_CAPABILITIES).find(
        (entry) => METHOD_NAMES[entry.paymentMethod]?.toLowerCase() === name.toLowerCase(),
      );
      expect(method?.separateCapture).toBe(true);
      expect(method?.automaticCapture).toBe(true);
    }
    expect(immediateOnThisAccount(PAYMENT_METHOD_CAPABILITIES)).toContain("gift cards");
  });

  test("the story has twelve scenes in order, each described in words", () => {
    expect(STORY_STEPS.map((step) => step.scene)).toEqual(
      Array.from({ length: 12 }, (_, index) => `s${index + 1}`),
    );
    for (const step of STORY_STEPS) expect(step.drawing.length).toBeGreaterThan(20);
  });

  test("lists read as words", () => {
    expect(listInWords([])).toBe("");
    expect(listInWords(["iDEAL"])).toBe("iDEAL");
    expect(listInWords(["iDEAL", "MB WAY", "Wero"])).toBe("iDEAL, MB WAY and Wero");
  });
});
