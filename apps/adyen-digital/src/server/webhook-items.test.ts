// Spec: knowledge/components/adyen-digital.md
import { test } from "bun:test";
import { assertEquals } from "../../../../testing/assert.ts";
import type { StandardWebhookItem } from "@suite/platform/hmac.ts";
import { unsignedSummary } from "./webhook-items.ts";

// F8, F13: anyone may post to /webhook, so an item that fails its HMAC is recorded as a few
// bounded fields, never its body: no amount reaches the timeline's formatter, no long string the
// disk.
test("an unsigned item is kept as a bounded summary", () => {
  const forged = {
    eventCode: "AUTHORISATION",
    pspReference: "P".repeat(5000),
    merchantReference: "order-1",
    success: "true",
    amount: { value: 1, currency: "not a currency" },
    additionalData: { note: "x".repeat(100_000) },
  } as unknown as StandardWebhookItem;
  assertEquals(unsignedSummary(forged), {
    eventCode: "AUTHORISATION",
    pspReference: "P".repeat(80),
    merchantReference: "order-1",
    success: "true",
  });
  assertEquals(
    unsignedSummary({ eventCode: { nested: true } } as unknown as StandardWebhookItem),
    {},
  );
});
