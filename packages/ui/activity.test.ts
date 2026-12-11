// Spec: knowledge/components/ui-package.md
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { countedPath, VisibleClock } from "./activity.ts";

describe("the activity counts", () => {
  test("never count the console", () => {
    expect(countedPath("/")).toBe(true);
    expect(countedPath("/sessions")).toBe(true);
    expect(countedPath("/console")).toBe(false);
    expect(countedPath("/console/feedback")).toBe(false);
    expect(countedPath("/consoles")).toBe(true);
  });

  test("count visible time only, in whole seconds, keeping the remainder", () => {
    let now = 0;
    const clock = new VisibleClock(() => now, true);
    now = 2500;
    expect(clock.take()).toBe(2);
    clock.hidden();
    now = 60_000;
    expect(clock.take()).toBe(0);
    clock.shown();
    now = 60_600;
    expect(clock.take()).toBe(1);
  });

  test("start hidden when the page loads in a background tab", () => {
    let now = 0;
    const clock = new VisibleClock(() => now, false);
    now = 30_000;
    expect(clock.take()).toBe(0);
    clock.shown();
    clock.shown();
    now = 31_000;
    expect(clock.take()).toBe(1);
  });
});

test("the store's tracker counts by the same clock and rules", () => {
  const root = join(import.meta.dir, "..", "..");
  const part = (path: string) => {
    const source = readFileSync(join(root, path), "utf8");
    return source.slice(source.indexOf("export const PING_MS"), source.indexOf("let lastView"));
  };
  expect(part("apps/adyen-agentic-commerce/src/lib/activity.ts")).toBe(
    part("packages/ui/activity.ts"),
  );
});
