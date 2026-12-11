// Spec: knowledge/components/ui-package.md
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  bankAt,
  driftPath,
  driftProfile,
  particleCount,
  restFade,
  riseFade,
  topFade,
} from "./ambience-field.ts";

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

test("a working page gets under half the particles of the front page", () => {
  expect(particleCount("winter", 1440, 900, "quiet")).toBe(39);
  expect(particleCount("winter", 375, 812, "quiet")).toBe(11);
  expect(particleCount("winter", 3840, 2160, "quiet")).toBe(50);
  expect(particleCount("autumn", 1440, 900, "quiet")).toBeLessThanOrEqual(18);
});

test("a particle fades in under the top, and a rising one out under it", () => {
  expect(topFade(-5)).toBe(0);
  expect(topFade(20)).toBe(0.5);
  expect(topFade(400)).toBe(1);
  expect(riseFade(-1, 800)).toBe(0);
  expect(riseFade(400, 800)).toBe(1);
  expect(riseFade(770, 800)).toBe(0.5);
});

test("a landed particle stays whole for a third of its rest, then melts away by its end", () => {
  expect(restFade(0, 3)).toBe(1);
  expect(restFade(1, 3)).toBe(1);
  expect(restFade(2, 3)).toBe(0.5);
  expect(restFade(3, 3)).toBe(0);
  expect(restFade(0, 0)).toBe(0);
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

test("a flake lands on the higher of the two banks, thin at the edges, never above the box", () => {
  const profile = driftProfile([
    [7, 20],
    [31, 27],
  ]);
  expect(profile.length).toBe(101);
  expect(profile[0]).toBe(0);
  expect(profile[100]).toBe(0);
  for (const share of profile) {
    expect(share).toBeGreaterThanOrEqual(0);
    expect(share).toBeLessThanOrEqual(1);
  }
  const back = driftProfile([[7, 20]]);
  const front = driftProfile([[31, 27]]);
  for (const [index, share] of profile.entries()) {
    expect(share).toBe(Math.max(back[index] ?? 0, front[index] ?? 0));
  }
  expect(bankAt(profile, 26, 0, 1000)).toBe(0);
  expect(bankAt(profile, 26, 500, 1000)).toBeCloseTo((profile[50] ?? 0) * 26);
  expect(bankAt(profile, 26, 5000, 1000)).toBe(0);
  expect(bankAt([], 26, 500, 1000)).toBe(0);
});
