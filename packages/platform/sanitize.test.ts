import { test } from "bun:test";
import { assertEquals, assertThrows } from "../../tools/testing/assert.ts";
import {
  rejectRawCardData,
  SANITIZED_DEPTH_MAX,
  SANITIZED_STRING_MAX,
  sanitize,
  withoutVisitorData,
} from "./sanitize.ts";
import type { JsonValue } from "./types.ts";

test("only real infrastructure credentials are redacted before persistence", () => {
  const safe = sanitize({
    apiKey: "AQE-secret",
    authorization: "Bearer secret",
    shopperEmail: "shopper@example.com",
    nested: {
      sessionData: "session-secret",
      sdkData: "sdk-blob",
      harmless: "visible",
    },
  }) as Record<string, unknown>;

  assertEquals(safe.apiKey, "[redacted]");
  assertEquals(safe.authorization, "[redacted]");
  // This is a TEST playground: fixture shopper data and Adyen's opaque
  // sessionData/sdkData blobs stay in full so the inspector stays useful.
  assertEquals(safe.shopperEmail, "shopper@example.com");
  assertEquals((safe.nested as Record<string, unknown>).sessionData, "session-secret");
  assertEquals((safe.nested as Record<string, unknown>).sdkData, "sdk-blob");
  assertEquals((safe.nested as Record<string, unknown>).harmless, "visible");
});

test("another visitor reads a recorded call's flow, not who paid", () => {
  // Made-up values in the shapes Adyen and Adyen Web use.
  const recorded = sanitize({
    request: {
      amount: { value: 1250, currency: "EUR" },
      reference: "digital-1-abcd",
      merchantAccount: "MadeUpTestAccount",
      shopperReference: "shopper-00112233445566778899aabbccddeeff",
      shopperIP: "198.51.100.23",
      shopperEmail: "someone@example.com",
      telephoneNumber: "+31600000000",
      dateOfBirth: "1990-01-01",
      socialSecurityNumber: "000000000",
      shopperName: { firstName: "Ada", lastName: "Example" },
      billingAddress: { street: "Main Street", city: "Amsterdam", country: "NL" },
      browserInfo: { userAgent: "MadeUpAgent/1.0", javaEnabled: false, screenWidth: 1440 },
      paymentMethod: {
        type: "sepadirectdebit",
        "sepa.ownerName": "Ada Example",
        "sepa.ibanNumber": "NL00TEST0000000000",
      },
      ach: { ownerName: "Ada Example", bankAccountNumber: "000123456789" },
      encryptedCardNumber: "adyenjs_0_1_25$made-up",
    },
    response: {
      resultCode: "Authorised",
      pspReference: "MADEUPPSP0000001",
      id: "CS-made-up",
      sessionData: "Ab02made-up",
      storedPaymentMethods: [{ id: "TOKEN-made-up", brand: "visa", holderName: "Ada Example" }],
    },
    webhook: {
      eventCode: "AUTHORISATION",
      success: "true",
      reason: "123456:1111:03/2030",
      additionalData: { ownerName: "Ada Example", iban: "NL00TEST0000000000", bankAccount: "x" },
    },
  });

  const shared = withoutVisitorData(recorded) as Record<string, Record<string, JsonValue>>;
  const at = (path: string) =>
    path
      .split("/")
      .reduce<JsonValue>(
        (value, key) => (value as Record<string, JsonValue> | JsonValue[])[key as never],
        shared,
      );

  for (const hidden of [
    "request/merchantAccount",
    "request/shopperReference",
    "request/shopperIP",
    "request/shopperEmail",
    "request/telephoneNumber",
    "request/dateOfBirth",
    "request/socialSecurityNumber",
    "request/shopperName/firstName",
    "request/billingAddress/street",
    "request/billingAddress/country",
    "request/browserInfo/userAgent",
    "request/browserInfo/javaEnabled",
    "request/browserInfo/screenWidth",
    "request/paymentMethod/sepa.ownerName",
    "request/paymentMethod/sepa.ibanNumber",
    "request/ach/ownerName",
    "request/ach/bankAccountNumber",
    "request/encryptedCardNumber",
    "response/id",
    "response/sessionData",
    "response/storedPaymentMethods/0/id",
    "response/storedPaymentMethods/0/holderName",
    "webhook/reason",
    "webhook/additionalData/ownerName",
    "webhook/additionalData/iban",
    "webhook/additionalData/bankAccount",
  ]) {
    assertEquals(at(hidden), "[redacted]", hidden);
  }

  assertEquals(at("request/amount"), { value: 1250, currency: "EUR" });
  assertEquals(at("request/reference"), "digital-1-abcd");
  assertEquals(at("request/paymentMethod/type"), "sepadirectdebit");
  assertEquals(at("response/resultCode"), "Authorised");
  assertEquals(at("response/pspReference"), "MADEUPPSP0000001");
  assertEquals(at("response/storedPaymentMethods/0/brand"), "visa");
  assertEquals(at("webhook/eventCode"), "AUTHORISATION");
  assertEquals(at("webhook/success"), "true");
  // A value with no key of its own, such as a bare callback payload, is hidden as well.
  assertEquals(withoutVisitorData("Ada Example"), "[redacted]");
  assertEquals(withoutVisitorData(null), null);
});

test("raw PAN and CVC are rejected while Adyen encrypted fields are accepted", () => {
  assertThrows(
    () => rejectRawCardData({ paymentMethod: { cardNumber: "4111111111111111" } }),
    Error,
    "Raw card data is forbidden",
  );
  rejectRawCardData({
    paymentMethod: {
      encryptedCardNumber: "adyenjs_0_1_25$encrypted",
      encryptedSecurityCode: "adyenjs_0_1_25$encrypted",
    },
  });
});

// F15: a recorded payload is often a visitor's own text.
test("a long string is cut and deep nesting is not followed", () => {
  const cut = sanitize({ note: "x".repeat(SANITIZED_STRING_MAX + 10) }) as Record<string, string>;
  assertEquals(cut.note?.length, SANITIZED_STRING_MAX + 1);
  let deep: unknown = "bottom";
  for (let i = 0; i < 100; i++) deep = { next: deep };
  const text = JSON.stringify(sanitize(deep));
  assertEquals(text.includes("bottom"), false);
  assertEquals(text.split("next").length - 1, SANITIZED_DEPTH_MAX);
});

// The cuts bound a visitor's text, never a notification field the ledger or the timeline reads.
test("a notification item passes the cuts whole", () => {
  const item = {
    NotificationRequestItem: {
      amount: { value: 1000, currency: "EUR" },
      eventCode: "AUTHORISATION",
      eventDate: "2026-12-11T10:00:00+01:00",
      merchantAccountCode: "TestMerchant",
      merchantReference: "digital-1796983410415-abcd1234",
      pspReference: "MADEUPPSP0000001",
      reason: "082:1111:03/2030",
      success: "true",
      additionalData: { paymentMethodVariant: "visa", nested: { level: { deep: "kept" } } },
    },
  };
  assertEquals(sanitize(item), item as unknown as JsonValue);
});
