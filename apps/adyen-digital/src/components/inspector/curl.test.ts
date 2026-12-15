import { test } from "bun:test";
import { assertEquals, assertStringIncludes } from "../../../../../tools/testing/assert.ts";
import { asCurl } from "./curl.ts";

test("a POST replays its body and leaves the API key to the environment", () => {
  const command = asCurl("POST", "https://checkout-test.adyen.com/v72/payments", {
    reference: "o'brien",
  });
  assertEquals(
    command.split(" \\\n")[0],
    "curl -X POST 'https://checkout-test.adyen.com/v72/payments'",
  );
  assertStringIncludes(command, `-H "X-API-Key: $ADYEN_API_KEY"`);
  // The quote in the value survives the single-quoted body.
  assertStringIncludes(command, `"reference": "o'\\''brien"`);
});

test("a GET sends no body", () => {
  const command = asCurl("GET", "https://checkout-test.adyen.com/v72/paymentLinks/PL123", {
    linkId: "PL123",
  });
  assertStringIncludes(command, "/paymentLinks/PL123'");
  assertEquals(command.includes(" -d "), false);
});

test("a quote in a recorded endpoint cannot end the quoting and run a command", () => {
  const endpoint = "https://checkout-test.adyen.com/v72/payments/X'$(touch pwned)'/cancels";
  const command = asCurl("POST", endpoint, {});
  assertEquals(
    command.split(" \\\n")[0],
    "curl -X POST 'https://checkout-test.adyen.com/v72/payments/X'\\''$(touch pwned)'\\''/cancels'",
  );
});

test("the shell reads the copied endpoint back unchanged and runs nothing", () => {
  const endpoint =
    "https://checkout-test.adyen.com/v72/payments/X'$(echo ran)`echo ran`;echo ran'/cancels";
  const quoted = asCurl("GET", endpoint, {})
    .split(" \\\n")[0]
    .replace(/^curl -X GET /, "");
  const shell = Bun.spawnSync(["sh", "-c", `printf %s ${quoted}`]);
  assertEquals(shell.stdout.toString(), endpoint);
});

test("a method that is not a plain verb is replaced, never pasted", () => {
  assertEquals(
    asCurl("POST;id", "https://x.test/", {}).split(" \\\n")[0],
    "curl -X POST 'https://x.test/'",
  );
});
