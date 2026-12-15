import { test } from "bun:test";
import type { OrderAggregate } from "@suite/platform/types.ts";
import { assertEquals } from "../../../../tools/testing/assert.ts";
import { mayContinue } from "./payments.ts";

const order = (flow: string) => ({ id: "order-1", flow }) as OrderAggregate;

test("a payment continues only the gift-card order its own visitor made under the selected profile", () => {
  assertEquals(mayContinue(order("partial-payment"), true, "profile-a", "profile-a"), true);
  // Someone else's order, read from its maker's timeline claim.
  assertEquals(mayContinue(order("partial-payment"), false, "profile-a", "profile-a"), false);
  // The visitor's own order, but made under another profile or none recorded.
  assertEquals(mayContinue(order("partial-payment"), true, "profile-a", "profile-b"), false);
  assertEquals(mayContinue(order("partial-payment"), true, "profile-a", undefined), false);
});

test("an order no browser should name never takes a payment, even its maker's", () => {
  for (const flow of ["advanced-dropin", "api-only-pci", "sessions-dropin", "pay-by-link", "mit"]) {
    assertEquals(mayContinue(order(flow), true, "profile-a", "profile-a"), false, flow);
  }
});
