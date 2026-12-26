// Spec: knowledge/components/platform-package.md
import { test } from "bun:test";
import { assert, assertThrows } from "../../tools/testing/assert.ts";
import { AdyenTestClient } from "./adyen.ts";
import { assertTestOnly, profileIsTestOnly } from "./test-only.ts";

const PROFILE = { apiKey: "fake-test-api-key", merchantAccount: "TestMerchant" };
// Adyen marks a client key by its first characters, `test_` or `live_`, and nothing else.
const UNMARKED = [
  "FAKECLIENTKEY",
  "pub_FAKECLIENTKEY",
  "TEST_FAKECLIENTKEY",
  "xtest_FAKECLIENTKEY",
];

for (const clientKey of UNMARKED) {
  test(`a client key without Adyen's test mark is refused, unnamed: ${clientKey}`, () => {
    for (const refused of [
      () => assertTestOnly({ clientKey }),
      () => profileIsTestOnly({ ...PROFILE, clientKey }),
      () => new AdyenTestClient({ ...PROFILE, clientKey }),
    ]) {
      const error = assertThrows(refused, Error, "must be a TEST client key (test_");
      assert(!error.message.includes("FAKECLIENTKEY"));
    }
  });
}

test("a LIVE client key is refused by name of its kind, never by its value", () => {
  for (const clientKey of ["live_FAKECLIENTKEY", "LIVE_FAKECLIENTKEY", " live_FAKECLIENTKEY"]) {
    const error = assertThrows(() => assertTestOnly({ clientKey }), Error, "LIVE client key");
    assert(!error.message.includes("FAKECLIENTKEY"));
  }
});

test("a marked client key passes, spaces around a pasted one included, and so does none", () => {
  assertTestOnly({ clientKey: "test_FAKECLIENTKEY" });
  assertTestOnly({ clientKey: " test_FAKECLIENTKEY\n" });
  profileIsTestOnly(PROFILE);
  profileIsTestOnly({ ...PROFILE, clientKey: "" });
});
