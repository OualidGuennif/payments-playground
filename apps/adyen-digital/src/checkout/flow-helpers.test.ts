// Spec: knowledge/components/adyen-digital.md
import { describe, expect, test } from "bun:test";
import {
  CUSTOM_CARD_MARKUP,
  CUSTOM_CARD_PLACEHOLDERS,
  challengeWindowSize,
  fieldErrorWords,
  singleFlight,
  staysInThreeDS,
} from "./flow-helpers.ts";

describe("the API-only card form", () => {
  test("holds the three Secure Fields once each, and the name as the page's own input", () => {
    for (const field of ["encryptedCardNumber", "encryptedExpiryDate", "encryptedSecurityCode"]) {
      expect(CUSTOM_CARD_MARKUP.split(`data-cse="${field}"`).length, field).toBe(2);
      expect(CUSTOM_CARD_MARKUP.split(`data-field="${field}"`).length, field).toBe(2);
    }
    expect(CUSTOM_CARD_MARKUP).toContain('id="customCardHolderName"');
    expect(CUSTOM_CARD_MARKUP).toContain('autocomplete="cc-name"');
  });

  test("has no input of its own for card data: only Adyen's fields take it", () => {
    expect(CUSTOM_CARD_MARKUP.match(/<input/g)?.length).toBe(1);
    expect(CUSTOM_CARD_MARKUP).not.toMatch(/autocomplete="cc-(number|exp|csc)/);
  });

  test("borrows no Drop-in class and carries no inline style", () => {
    expect(CUSTOM_CARD_MARKUP).not.toContain("adyen-checkout__");
    expect(CUSTOM_CARD_MARKUP).not.toContain("style=");
  });

  test("starts with its Pay button off, until Adyen configured the fields", () => {
    expect(CUSTOM_CARD_MARKUP).toMatch(/data-role="submit" disabled/);
    expect(CUSTOM_CARD_MARKUP).toContain('data-state="loading"');
  });

  test("its placeholders show a format, never a usable card number", () => {
    expect(CUSTOM_CARD_PLACEHOLDERS.cardNumber).toBe("1234 5678 9012 3456");
    expect(CUSTOM_CARD_PLACEHOLDERS.expiryDate).toBe("MM/YY");
  });
});

describe("a Secure Field's error", () => {
  test("is its words in the shopper's language", () => {
    expect(
      fieldErrorWords({ error: "error.va.sf-cc-num.02", errorI18n: "Enter a valid number" }),
    ).toBe("Enter a valid number");
    expect(fieldErrorWords({ error: "x", errorMessage: "Incomplete field" })).toBe(
      "Incomplete field",
    );
  });

  test("is nothing for a field Adyen Web keeps an empty entry for", () => {
    expect(fieldErrorWords({ error: "", errorI18n: "", isValid: true })).toBe("");
    expect(fieldErrorWords(null)).toBe("");
    expect(fieldErrorWords(undefined)).toBe("");
    expect(fieldErrorWords(false)).toBe("");
  });

  test("falls back to plain words when Adyen Web names an error without any", () => {
    expect(fieldErrorWords({ error: "error.va.sf-cc-num.02" })).toBe("Check this field.");
  });
});

describe("the 3D Secure popup", () => {
  test("asks the issuer for the largest window the screen holds with its margins", () => {
    expect(challengeWindowSize(1440, 900)).toBe("03");
    expect(challengeWindowSize(564, 664)).toBe("03");
    expect(challengeWindowSize(1440, 663)).toBe("02");
    expect(challengeWindowSize(563, 900)).toBe("02");
    expect(challengeWindowSize(454, 464)).toBe("02");
  });

  test("fills the screen where the smallest framed window would not fit", () => {
    expect(challengeWindowSize(375, 812)).toBe("05");
    expect(challengeWindowSize(453, 900)).toBe("05");
    expect(challengeWindowSize(812, 375)).toBe("05");
  });

  test("keeps Adyen's own default when the screen is unknown", () => {
    expect(challengeWindowSize(Number.NaN, 800)).toBe("02");
    expect(challengeWindowSize(1440, Number.POSITIVE_INFINITY)).toBe("02");
  });

  test("stays open only while the next step is 3D Secure again", () => {
    expect(staysInThreeDS({ action: { type: "threeDS2", subtype: "challenge" } })).toBe(true);
    expect(staysInThreeDS({ action: { type: "redirect" } })).toBe(false);
    expect(staysInThreeDS({ resultCode: "Authorised" })).toBe(false);
    expect(staysInThreeDS({ action: "threeDS2" })).toBe(false);
    expect(staysInThreeDS(null)).toBe(false);
    expect(staysInThreeDS(undefined)).toBe(false);
  });
});

describe("one payment at a time", () => {
  test("refuses a second start until the first one ends", () => {
    const flight = singleFlight();
    expect(flight.busy).toBe(false);
    expect(flight.start()).toBe(true);
    expect(flight.busy).toBe(true);
    expect(flight.start()).toBe(false);
    expect(flight.start()).toBe(false);
    flight.end();
    expect(flight.busy).toBe(false);
    expect(flight.start()).toBe(true);
  });

  test("keeps each form's payment apart", () => {
    const first = singleFlight();
    const second = singleFlight();
    expect(first.start()).toBe(true);
    expect(second.start()).toBe(true);
    first.end();
    expect(second.start()).toBe(false);
  });
});
