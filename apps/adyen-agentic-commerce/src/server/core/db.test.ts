// Spec: knowledge/components/adyen-agentic-commerce.md
import { beforeEach, describe, expect, test } from "bun:test";
import { nextCount, openDatabase, put, remove, useDatabase } from "./db";

describe("named counts", () => {
  beforeEach(() => {
    // biome-ignore lint/correctness/useHookAtTopLevel: useDatabase swaps the store's database; it is not a React hook.
    useDatabase(openDatabase(":memory:"));
  });

  test("a count starts at 1 and moves by one, each name on its own", () => {
    expect([nextCount("orders"), nextCount("orders"), nextCount("orders")]).toEqual([1, 2, 3]);
    expect(nextCount("other")).toBe(1);
    expect(nextCount("orders")).toBe(4);
  });

  test("a removed order never frees its number", () => {
    const first = nextCount("orders");
    put("orders", "ord_a", { number: first });
    remove("orders", "ord_a");
    expect(nextCount("orders")).toBe(first + 1);
  });
});
