import { test } from "bun:test";
import { assertEquals } from "../../../../../tools/testing/assert.ts";
import { rowOf, type TimelineEntry } from "./Timeline.tsx";

const callback = (name: string, payload: unknown): TimelineEntry => ({
  id: "cb_1",
  kind: "frontend_callback",
  name,
  status: "recorded",
  occurredAt: "2026-12-07T10:00:00.000Z",
  payload,
});

// POST /api/callbacks stores any payload a visitor posts under any order: the Back Office draws it.
test("a BIN lookup whose brands are not a list reads as no brand, never a crash", () => {
  for (const detectedBrands of [5, { length: 2 }, "visa", null, true]) {
    const row = rowOf(callback("onBinLookup", { detectedBrands }), "sdk", null);
    assertEquals(row.summary, []);
  }
});

test("a BIN lookup keeps the text brands of a list and drops the rest", () => {
  const row = rowOf(
    callback("onBinLookup", { detectedBrands: ["visa", { x: 1 }, 7, ""] }),
    "sdk",
    null,
  );
  assertEquals(row.summary, ["visa", "7"]);
  assertEquals(rowOf(callback("onBinLookup", { supportedBrands: ["mc"] }), "sdk", null).summary, [
    "mc",
  ]);
});

test("no recorded callback payload makes a row throw", () => {
  const odd = [
    5,
    "x",
    null,
    [],
    [1, 2],
    { data: 7 },
    { data: { details: 3 } },
    { detectedBrands: 5 },
  ];
  const names = [
    "onChange",
    "onSubmit",
    "beforeSubmit",
    "onAdditionalDetails",
    "onActionHandled",
    "onBinLookup",
    "onError",
    "custom",
  ];
  for (const name of names)
    for (const payload of odd) {
      const row = rowOf(callback(name, payload), "sdk", null);
      assertEquals(row.title, name);
      assertEquals(
        row.summary.every((part) => typeof part === "string"),
        true,
      );
    }
});
