// Spec: knowledge/components/platform-package.md
// @req REQ-001
import { test } from "bun:test";
import { assert, assertThrows } from "../../tools/testing/assert.ts";
import { AdyenTestClient } from "./adyen.ts";
import { assertTestOnly, profileIsTestOnly } from "./test-only.ts";

const PROFILE = { apiKey: "fake-test-api-key", merchantAccount: "TestMerchant" };
// Every live address of Adyen carries "-live" after the name of its API.
const LIVE_ADDRESSES = [
  "https://1797a841fbb37ca7-AdyenDemo-checkout-live.adyenpayments.com/checkout/v72/payments",
  "https://checkout-live.adyen.com/v72/sessions",
  "https://CHECKOUT-LIVE.adyen.com/v72/sessions",
  "https://pal-live.adyen.com/pal/servlet/Payment/v68/authorise",
  "https://1797a841fbb37ca7-AdyenDemo-pal-live.adyenpayments.com/pal/servlet/Payment/v68/capture",
  "https://terminal-api-live.adyen.com/sync",
  "https://device-api-live.adyen.com/v1",
];

test("the shared guard refuses a live environment, whatever its spelling", () => {
  for (const environment of ["live", "LIVE", "live-us", "production"]) {
    assertThrows(() => assertTestOnly({ environment }), Error, "TEST environment");
  }
  assertTestOnly({ environment: "test" });
  assertTestOnly({ environment: "TEST" });
});

test("the shared guard refuses a live address", () => {
  for (const endpoint of LIVE_ADDRESSES) {
    assertThrows(() => assertTestOnly({ endpoint }), Error, "LIVE endpoints are blocked");
  }
  assertTestOnly({ endpoint: "https://checkout-test.adyen.com/v72/sessions" });
  assertTestOnly({ endpoint: "https://pal-test.adyen.com/pal/servlet/Payment/v68/authorise" });
});

test("a live address in any value of a profile is refused before a client exists", () => {
  for (const address of LIVE_ADDRESSES) {
    for (const secrets of [
      { ...PROFILE, merchantAccount: address },
      { ...PROFILE, apiKey: address },
      { ...PROFILE, hmacKey: address },
    ]) {
      const error = assertThrows(() => profileIsTestOnly(secrets), Error, "LIVE endpoint");
      assert(!error.message.includes("AdyenDemo"));
      assertThrows(() => new AdyenTestClient(secrets), Error);
    }
  }
  profileIsTestOnly(PROFILE);
});
