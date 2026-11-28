import { test } from "bun:test";
import { assert, assertEquals, assertNotEquals } from "../../testing/assert.ts";
import { shopperReferenceFor } from "./shopper.ts";

const SECRET = "test-signing-secret";
const SESSION = "0b6f6c1e-5a0f-4f0e-9c56-0a2b1c3d4e5f";

test("a session keeps its shopper reference, and two sessions never share one", async () => {
  const reference = await shopperReferenceFor(SECRET, SESSION);
  assertEquals(await shopperReferenceFor(SECRET, SESSION), reference);
  assertNotEquals(
    await shopperReferenceFor(SECRET, "9d2c7a44-1b3e-4c5d-8e6f-7a8b9c0d1e2f"),
    reference,
  );
});

test("the reference shows neither the session id nor the secret, and follows the secret", async () => {
  const reference = await shopperReferenceFor(SECRET, SESSION);
  assert(/^shopper-[0-9a-f]{32}$/.test(reference), reference);
  assert(!reference.includes(SESSION.replaceAll("-", "").slice(0, 8)), "the id leaks");
  assertNotEquals(await shopperReferenceFor("another-secret", SESSION), reference);
});
