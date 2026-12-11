// Spec: knowledge/components/ui-package.md
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { driftPath, edgeFade, particleCount, riseFade } from "./ambience-field.ts";

const ROOT = join(import.meta.dir, "..", "..");
const body = (path: string) => {
  const source = readFileSync(join(ROOT, path), "utf8");
  return source.slice(source.indexOf("export type AmbienceSeason"));
};

test("the agentic store's copy of the field is the same code below its header", () => {
  expect(body("apps/adyen-agentic-commerce/src/lib/ambience-field.ts")).toBe(
    body("packages/ui/ambience-field.ts"),
  );
});

test("the snow stays light: a phone gets its floor, a wide screen at most 110 flakes", () => {
  expect(particleCount("winter", 375, 812)).toBe(22);
  expect(particleCount("winter", 1440, 900)).toBe(86);
  expect(particleCount("winter", 3840, 2160)).toBe(110);
  expect(particleCount("autumn", 1440, 900)).toBeLessThanOrEqual(40);
  expect(particleCount("winter", 0, 0)).toBe(22);
});

test("a falling particle fades in under the top and settles into the drift", () => {
  expect(edgeFade(-5, 800, 18)).toBe(0);
  expect(edgeFade(20, 800, 18)).toBe(0.5);
  expect(edgeFade(400, 800, 18)).toBe(1);
  expect(edgeFade(791, 800, 18)).toBe(0.5);
  expect(edgeFade(801, 800, 18)).toBe(0);
  expect(riseFade(-1, 800)).toBe(0);
  expect(riseFade(400, 800)).toBe(1);
});

test("the drift is one closed bank inside its box, low, and thin at both ends", () => {
  const path = driftPath(31, 27);
  expect(path).toBe(driftPath(31, 27));
  expect(path).not.toBe(driftPath(7, 27));
  expect(path.startsWith("M0,40 L0,40.0 ")).toBe(true);
  expect(path.endsWith(" L1000,40.0 Z")).toBe(true);
  const heights = [...path.matchAll(/L(\d+),([\d.]+)/g)].map((match) => Number(match[2]));
  expect(heights.length).toBe(101);
  expect(Math.min(...heights)).toBeGreaterThan(0);
  expect(Math.max(...heights)).toBeLessThanOrEqual(40);
});
