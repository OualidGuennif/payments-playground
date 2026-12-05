// Spec: knowledge/components/agentic-storefront.md
import { describe, expect, test } from "bun:test";
import { ACCEPTED_WAIT_MS, afterAccepted, stillPaying } from "./acceptedWait";

const held = { status: "complete_in_progress" };

describe("the wait for the webhook's order after Adyen Web accepted a payment", () => {
  test("an order ends the wait, whatever else the read says", () => {
    expect(afterAccepted({ status: "completed", order: { id: "ord_1" } }, undefined, 0)).toEqual({
      step: "order",
      orderId: "ord_1",
    });
    expect(afterAccepted({ ...held, order: { id: "ord_2" } }, undefined, ACCEPTED_WAIT_MS)).toEqual(
      { step: "order", orderId: "ord_2" },
    );
  });

  test("a held checkout is read every 1.5 s for a minute, then every 5 s", () => {
    expect(afterAccepted(held, undefined, 0)).toEqual({ step: "wait", inMs: 1_500 });
    expect(afterAccepted(held, undefined, 59_999)).toEqual({ step: "wait", inMs: 1_500 });
    expect(afterAccepted(held, undefined, 60_000)).toEqual({ step: "wait", inMs: 5_000 });
  });

  test("the wait ends with the store's hold: no page reads for ever", () => {
    expect(afterAccepted(held, undefined, ACCEPTED_WAIT_MS - 1).step).toBe("wait");
    expect(afterAccepted(held, undefined, ACCEPTED_WAIT_MS)).toEqual({ step: "stop" });
  });

  test("a checkout the store let go with no order can be paid again", () => {
    for (const status of ["ready_for_complete", "incomplete", "requires_escalation"])
      expect(afterAccepted({ status }, undefined, 3_000)).toEqual({ step: "reopened" });
  });

  test("a canceled checkout, or one this visitor may no longer read, ends the wait", () => {
    expect(afterAccepted({ status: "canceled" }, undefined, 3_000)).toEqual({ step: "stop" });
    for (const refused of [401, 403, 404])
      expect(afterAccepted(null, refused, 3_000)).toEqual({ step: "stop" });
  });

  test("only a wait keeps the payment under way: an end of any kind frees the wallets' holder", () => {
    expect(stillPaying(afterAccepted(held, undefined, 3_000))).toBe(true);
    expect(stillPaying(afterAccepted({ status: "incomplete" }, undefined, 3_000))).toBe(false);
    expect(stillPaying(afterAccepted({ status: "canceled" }, undefined, 3_000))).toBe(false);
    expect(stillPaying(afterAccepted(null, 404, 3_000))).toBe(false);
    expect(stillPaying(afterAccepted(held, undefined, ACCEPTED_WAIT_MS))).toBe(false);
    expect(stillPaying({ step: "order", orderId: "o1" })).toBe(false);
  });

  test("a read that failed for another reason is tried again", () => {
    expect(afterAccepted(null, 502, 3_000)).toEqual({ step: "wait", inMs: 1_500 });
    expect(afterAccepted(undefined, undefined, 90_000)).toEqual({ step: "wait", inMs: 5_000 });
  });
});
