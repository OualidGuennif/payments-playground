// Spec: knowledge/components/platform-package.md
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ACTIVE_SEC_PER_DAY,
  Analytics,
  countryFrom,
  isBot,
  normalizePath,
  PAGEVIEWS_PER_VISITOR,
  parseActivity,
  RETENTION_DAYS,
  TESTS_PER_VISITOR,
  type Visit,
} from "./analytics.ts";

const ROOT = join(import.meta.dir, "..", "..");
const body = (path: string) => {
  const source = readFileSync(join(ROOT, path), "utf8");
  return source.slice(source.indexOf("import type { Database }"));
};

const CHROME = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
const visit = (client: string, country = "FR"): Visit => ({ client, userAgent: CHROME, country });
const DAY = 86_400_000;

function clock(start = Date.parse("2026-12-11T10:00:00Z")) {
  const state = { now: start };
  return { state, now: () => state.now };
}

test("the store's copy is the same code below its header", () => {
  expect(body("apps/adyen-agentic-commerce/src/server/analytics/analytics.ts")).toBe(
    body("packages/platform/analytics.ts"),
  );
});

test("the country is Cloudflare's two capitals, else Unknown, never a guess", () => {
  expect(countryFrom("FR")).toBe("FR");
  expect(countryFrom(" US ")).toBe("US");
  for (const value of ["XX", "T1", "fr", "FRA", "", null, undefined, "F1"])
    expect(countryFrom(value)).toBe("Unknown");
});

test("bots, scripts and the host's own probes are not visitors", () => {
  for (const agent of [
    "Googlebot/2.1",
    "curl/8.4",
    "python-requests/2.31",
    "Render/1.0",
    "HeadlessChrome",
    "",
  ])
    expect(isBot(agent)).toBe(true);
  expect(isBot(CHROME)).toBe(false);
});

test("an activity body is kind, path and seconds only, clamped", () => {
  expect(parseActivity({ kind: "view", path: "/sessions?x=1#y" })).toEqual({
    kind: "view",
    path: "/sessions",
    activeSec: 0,
  });
  expect(parseActivity({ kind: "ping", path: "/", activeSec: 99_999 })?.activeSec).toBe(1_800);
  expect(parseActivity({ kind: "ping", path: "/", activeSec: -5 })?.activeSec).toBe(0);
  expect(parseActivity({ kind: "view", path: "/", extra: 1 })).toBeUndefined();
  expect(parseActivity({ kind: "click", path: "/" })).toBeUndefined();
  expect(parseActivity({ kind: "view", path: "https://evil.test/" })).toBeUndefined();
  expect(parseActivity({ kind: "view", path: "//evil.test/" })).toBeUndefined();
  expect(parseActivity({ kind: "ping", path: "/", activeSec: "60" })).toBeUndefined();
  expect(parseActivity([])).toBeUndefined();
  expect(normalizePath(`/${"a".repeat(300)}`)?.length).toBe(120);
  expect(normalizePath("/<script>")).toBeUndefined();
  expect(normalizePath("/checkout/3f2b8c1e-9a4d-4e2f-8b7a-1c2d3e4f5a6b")).toBe("/checkout/:id");
  expect(normalizePath("/orders/ord_8f3k2m9x7q1w5e4r")).toBe("/orders/:id");
  expect(normalizePath("/products/linen-overshirt-in-sand")).toBe(
    "/products/linen-overshirt-in-sand",
  );
});

test("no raw address is ever written: a visitor is a labelled daily HMAC", () => {
  const db = new Database(":memory:");
  const analytics = new Analytics(db, clock().now);
  analytics.record(visit("203.0.113.7"), { kind: "view", path: "/", activeSec: 0 });
  analytics.transaction(visit("2001:db8:1:2::/64"));
  const dump = JSON.stringify(
    ["analytics_daily_visitors", "analytics_daily_visitor_paths", "analytics_daily_salts"].map(
      (table) => db.query(`SELECT * FROM ${table}`).all(),
    ),
  );
  expect(dump).not.toContain("203.0.113.7");
  expect(dump).not.toContain("2001:db8");
  const hashes = db.query("SELECT visitor_hash FROM analytics_daily_visitors").all() as Array<{
    visitor_hash: string;
  }>;
  for (const { visitor_hash } of hashes)
    expect(visitor_hash).toMatch(/^hmac-sha256:daily:[0-9a-f]{64}$/);
});

test("the day after, totals stay and the visitors, paths and salt are gone", () => {
  const db = new Database(":memory:");
  const time = clock();
  const analytics = new Analytics(db, time.now);
  analytics.record(visit("198.51.100.1"), { kind: "view", path: "/", activeSec: 0 });
  analytics.record(visit("198.51.100.1"), { kind: "ping", path: "/", activeSec: 120 });
  analytics.record(visit("198.51.100.2", "DE"), { kind: "view", path: "/sessions", activeSec: 0 });
  analytics.transaction(visit("198.51.100.2", "DE"));
  analytics.transaction(visit("198.51.100.2", "DE"));
  const todayHash = (
    db.query("SELECT visitor_hash FROM analytics_daily_visitors").get() as {
      visitor_hash: string;
    }
  ).visitor_hash;
  time.state.now += DAY;
  const report = analytics.report(7);
  const yesterday = report.days.at(-2);
  expect(yesterday).toMatchObject({
    visitors: 2,
    pageviews: 2,
    sessions: 1,
    txTotal: 2,
    txUsers: 1,
  });
  expect(yesterday?.buckets).toEqual([1, 0, 1, 0]);
  expect(report.countries.map((country) => country.code).sort()).toEqual(["DE", "FR"]);
  for (const table of [
    "analytics_daily_visitors",
    "analytics_daily_visitor_paths",
    "analytics_daily_salts",
  ])
    expect(db.query(`SELECT count(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
  // The same visitor today is a new, unlinkable hash.
  analytics.record(visit("198.51.100.1"), { kind: "view", path: "/", activeSec: 0 });
  const next = db.query("SELECT visitor_hash FROM analytics_daily_visitors").get() as {
    visitor_hash: string;
  };
  expect(next.visitor_hash).not.toBe(todayHash);
});

test("totals older than two years are deleted", () => {
  const db = new Database(":memory:");
  const time = clock();
  const analytics = new Analytics(db, time.now);
  analytics.record(visit("198.51.100.1"), { kind: "view", path: "/", activeSec: 0 });
  time.state.now += DAY;
  analytics.report(7);
  expect(db.query("SELECT count(*) AS n FROM analytics_daily_stats").get()).toEqual({ n: 1 });
  time.state.now += (RETENTION_DAYS + 1) * DAY;
  analytics.report(7);
  expect(db.query("SELECT count(*) AS n FROM analytics_daily_stats").get()).toEqual({ n: 0 });
  expect(db.query("SELECT count(*) AS n FROM analytics_daily_countries").get()).toEqual({ n: 0 });
});

test("a visitor's visible time is capped per post and per day; a bot and the console are skipped", () => {
  const db = new Database(":memory:");
  const analytics = new Analytics(db, clock().now);
  for (let index = 0; index < 20; index += 1)
    analytics.record(visit("198.51.100.9"), { kind: "ping", path: "/", activeSec: 1_800 });
  expect(analytics.report(1).days[0]?.totalSessionSec).toBe(ACTIVE_SEC_PER_DAY);
  expect(
    analytics.record(
      { ...visit("198.51.100.3"), userAgent: "curl/8" },
      { kind: "view", path: "/", activeSec: 0 },
    ),
  ).toBe(false);
  expect(
    analytics.record(visit("198.51.100.4"), { kind: "view", path: "/console", activeSec: 0 }),
  ).toBe(false);
  expect(analytics.transaction({ ...visit("198.51.100.5"), userAgent: "Googlebot" })).toBe(false);
  expect(analytics.report(1).days[0]?.visitors).toBe(1);
});

test("one visitor adds at most its cap of pageviews and tests to a day", () => {
  const db = new Database(":memory:");
  const analytics = new Analytics(db, clock().now);
  const looper = visit("198.51.100.7");
  for (let index = 0; index < PAGEVIEWS_PER_VISITOR + 25; index += 1)
    analytics.record(looper, { kind: "view", path: "/sessions", activeSec: 0 });
  for (let index = 0; index < TESTS_PER_VISITOR + 25; index += 1) analytics.transaction(looper);
  analytics.record(visit("198.51.100.8"), { kind: "view", path: "/sessions", activeSec: 0 });
  const report = analytics.report(1);
  expect(report.days[0]?.pageviews).toBe(PAGEVIEWS_PER_VISITOR + 1);
  expect(report.days[0]?.txTotal).toBe(TESTS_PER_VISITOR);
  expect(report.paths.find((row) => row.path === "/sessions")?.pageviews).toBe(
    PAGEVIEWS_PER_VISITOR + 1,
  );
});

test("a report spans its range, zero-filled, today's live numbers last", () => {
  const db = new Database(":memory:");
  const analytics = new Analytics(db, clock().now);
  analytics.record(visit("198.51.100.1"), { kind: "view", path: "/", activeSec: 0 });
  const report = analytics.report(30);
  expect(report.days.length).toBe(30);
  expect(report.days.at(-1)?.day).toBe("2026-12-11");
  expect(report.days.at(-1)?.visitors).toBe(1);
  expect(report.days[0]?.visitors).toBe(0);
  expect(analytics.report(5_000).rangeDays).toBe(RETENTION_DAYS);
});
