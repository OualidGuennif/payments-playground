// Spec: knowledge/components/ui-package.md
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type ConsoleDay,
  compact,
  countryName,
  CSV_HEADER,
  duration,
  flag,
  kpis,
  pageOf,
  ticks,
  toCsv,
} from "./console-figures.ts";

const ROOT = join(import.meta.dir, "..", "..");
const STORE = "apps/adyen-agentic-commerce/src/components/console/";
const from = (path: string, marker: string) => {
  const source = readFileSync(join(ROOT, path), "utf8");
  return source.slice(source.indexOf(marker));
};

const day = (over: Partial<ConsoleDay>): ConsoleDay => ({
  day: "2026-12-10",
  visitors: 0,
  pageviews: 0,
  sessions: 0,
  totalSessionSec: 0,
  medianSessionSec: 0,
  txTotal: 0,
  txUsers: 0,
  buckets: [0, 0, 0, 0],
  ...over,
});

describe("the store's copies of the console view", () => {
  test.each([
    ["packages/ui/console-figures.ts", "console-figures.ts", "export type ConsoleDay"],
    ["packages/ui/ConsoleCharts.tsx", "ConsoleCharts.tsx", "const HEIGHT"],
    ["packages/ui/ConsoleAnalytics.tsx", "ConsoleAnalytics.tsx", "export type LoadReport"],
    ["packages/ui/console.css", "console-analytics.css", "/* The console's rules */"],
  ])("%s is the same below its header", (source, copy, marker) => {
    expect(from(`${STORE}${copy}`, marker)).toBe(from(source, marker));
  });
});

describe("the console's figures", () => {
  test("sum a range's days, and average sessions over sessions, not days", () => {
    const figures = kpis([
      day({ visitors: 3, pageviews: 9, sessions: 3, totalSessionSec: 300, medianSessionSec: 90 }),
      day({ visitors: 1, pageviews: 2, sessions: 1, totalSessionSec: 500, medianSessionSec: 500 }),
      day({ txTotal: 6, txUsers: 2, visitors: 2, buckets: [0, 1, 0, 1] }),
    ]);
    expect(figures.visitors).toBe(6);
    expect(figures.pageviews).toBe(11);
    expect(figures.avgSessionSec).toBe(200);
    expect(figures.medianSessionSec).toBe(295);
    expect(figures.tests).toBe(6);
    expect(figures.testsPerVisitor).toBe(1);
    expect(figures.testsPerTester).toBe(3);
    expect(figures.buckets).toEqual([0, 1, 0, 1]);
  });

  test("read zero, never NaN, on an empty range", () => {
    const figures = kpis([day({})]);
    expect(figures.avgSessionSec).toBe(0);
    expect(figures.testsPerVisitor).toBe(0);
    expect(figures.testsPerTester).toBe(0);
  });

  test("put the axis on round steps that reach the highest value", () => {
    expect(ticks(0)).toEqual([0, 1]);
    expect(ticks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(ticks(130)).toEqual([0, 50, 100, 150]);
    expect(ticks(1)).toEqual([0, 1]);
    expect(ticks(3)).toEqual([0, 1, 2, 3]);
  });

  test("write numbers and durations as a reader says them", () => {
    expect(compact(1284)).toBe("1,284");
    expect(compact(12_900)).toBe("12.9K");
    expect(duration(45)).toBe("45 s");
    expect(duration(252)).toBe("4 min 12 s");
    expect(duration(7500)).toBe("2 h 05 min");
  });

  test("name a country, and say Unknown honestly", () => {
    expect(flag("FR")).toBe("🇫🇷");
    expect(countryName("FR")).toBe("France");
    expect(flag("Unknown")).toBe("🌐");
    expect(countryName("Unknown")).toBe("Unknown");
  });

  test("export a CSV whose every cell is a date or a number", () => {
    const csv = toCsv([
      day({ visitors: 2, sessions: 2, totalSessionSec: 61, buckets: [1, 1, 0, 0] }),
    ]);
    const [header, row] = csv.trim().split("\n");
    expect(header).toBe(CSV_HEADER);
    expect(row).toBe("2026-12-10,2,0,2,31,0,0,0,1,1,0,0");
    for (const cell of row?.split(",").slice(1) ?? []) expect(cell).toMatch(/^\d+$/);
  });

  test("page the days and keep the page in range", () => {
    const rows = Array.from({ length: 23 }, (_, i) => i);
    expect(pageOf(rows, 0, 10)).toEqual({ rows: rows.slice(0, 10), pages: 3 });
    expect(pageOf(rows, 9, 10).rows).toEqual([20, 21, 22]);
    expect(pageOf([], 0, 10)).toEqual({ rows: [], pages: 1 });
  });
});
