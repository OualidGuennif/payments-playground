// Spec: knowledge/operations/build-and-test.md
import type { Locator } from "@playwright/test";
import { describe, expect, test } from "bun:test";
import { fillSecret, HOP_MS } from "./fixtures.ts";

// Built at run time: a literal shaped like a key would trip the secret scan.
const SECRET = `${"s".repeat(6)}-Dummy-${"9".repeat(6)}`;

/** A locator whose fill() records its options and fails as `failure` says, or succeeds. */
function fakeLocator(failure?: string) {
  const options: unknown[] = [];
  const locator = {
    fill: async (_value: string, given?: unknown) => {
      options.push(given);
      if (failure !== undefined) throw new Error(failure);
    },
    toString: () => "locator('#email')",
  } as unknown as Locator;
  return { locator, options };
}

describe("fillSecret", () => {
  test("bounds the fill at HOP_MS by default, or at the timeout it is given", async () => {
    const plain = fakeLocator();
    await fillSecret(plain.locator, SECRET);
    expect(plain.options).toEqual([{ timeout: HOP_MS }]);
    const given = fakeLocator();
    await fillSecret(given.locator, SECRET, 1_500);
    expect(given.options).toEqual([{ timeout: 1_500 }]);
  });

  test("a timeout keeps Playwright's first line and drops its call log, which quotes the value", async () => {
    const { locator } = fakeLocator(
      `locator.fill: Timeout ${HOP_MS}ms exceeded.\nCall log:\n  - fill("${SECRET}")`,
    );
    const error = await fillSecret(locator, SECRET).catch((caught: Error) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      `Typing into locator('#email') failed; the value is withheld. locator.fill: Timeout ${HOP_MS}ms exceeded.`,
    );
  });

  test("a first line that holds a form of the value is withheld whole", async () => {
    const spaced = `${"p".repeat(5)} &${"q".repeat(5)}`;
    const encoded = encodeURIComponent(spaced);
    expect(encoded).not.toBe(spaced);
    const { locator } = fakeLocator(`fill("${encoded}") failed`);
    const error = await fillSecret(locator, spaced).catch((caught: Error) => caught);
    expect((error as Error).message).toBe(
      "Typing into locator('#email') failed; the value is withheld.",
    );
    expect((error as Error).cause).toBeUndefined();
  });
});
