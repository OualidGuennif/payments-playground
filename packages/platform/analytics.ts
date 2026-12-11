// Spec: knowledge/components/platform-package.md
// Cookieless visitor analytics in the app's own SQLite (ADR-036). A visitor of the day is an HMAC
// of the client key and the browser family under a random salt made for that UTC day; when the day
// ends its visitors are folded into daily totals and the rows and the salt are deleted, so no two
// days can be linked and no raw address is ever written. The agentic store keeps a copy of this
// file (src/server/analytics/analytics.ts) because it builds without packages/; analytics.test.ts
// keeps the two equal below this header.

import type { Database } from "bun:sqlite";
import { createHmac, randomBytes } from "node:crypto";

export const ANALYTICS_SCHEMA = `
CREATE TABLE IF NOT EXISTS analytics_daily_salts (
  day TEXT PRIMARY KEY,
  salt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS analytics_daily_visitors (
  day TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  first_seen_ms INTEGER NOT NULL,
  last_seen_ms INTEGER NOT NULL,
  active_sec INTEGER NOT NULL DEFAULT 0,
  pageviews INTEGER NOT NULL DEFAULT 0,
  tx_count INTEGER NOT NULL DEFAULT 0,
  country TEXT NOT NULL DEFAULT 'Unknown',
  PRIMARY KEY (day, visitor_hash)
);
CREATE TABLE IF NOT EXISTS analytics_daily_visitor_paths (
  day TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  path TEXT NOT NULL,
  pageviews INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, visitor_hash, path)
);
CREATE TABLE IF NOT EXISTS analytics_daily_stats (
  day TEXT PRIMARY KEY,
  unique_visitors INTEGER NOT NULL,
  pageviews INTEGER NOT NULL,
  sessions_count INTEGER NOT NULL,
  total_session_sec INTEGER NOT NULL,
  median_session_sec INTEGER NOT NULL,
  tx_total INTEGER NOT NULL,
  tx_users INTEGER NOT NULL,
  tx_bucket_0 INTEGER NOT NULL,
  tx_bucket_1 INTEGER NOT NULL,
  tx_bucket_2_5 INTEGER NOT NULL,
  tx_bucket_6p INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS analytics_daily_countries (
  day TEXT NOT NULL,
  country_code TEXT NOT NULL,
  unique_visitors INTEGER NOT NULL,
  pageviews INTEGER NOT NULL,
  PRIMARY KEY (day, country_code)
);
CREATE TABLE IF NOT EXISTS analytics_daily_paths (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  unique_visitors INTEGER NOT NULL,
  pageviews INTEGER NOT NULL,
  PRIMARY KEY (day, path)
);
`;

/** Daily totals are kept two years, then deleted. */
export const RETENTION_DAYS = 730;
/** Visible seconds one post may add, and one visitor may gather in a day (an idle tab skews less). */
export const ACTIVE_SEC_PER_POST = 1_800;
export const ACTIVE_SEC_PER_DAY = 6 * 3_600;
/** Bounds that keep a flood of made-up visitors or paths from growing the file. */
export const VISITORS_PER_DAY = 50_000;
export const PATHS_PER_VISITOR = 40;
/** What one visitor may add to a day: a script looping views or tests stays one heavy visitor,
    never the day's traffic. */
export const PAGEVIEWS_PER_VISITOR = 1_000;
export const TESTS_PER_VISITOR = 300;
const PATH_MAX = 120;
const DAY_MS = 86_400_000;

const BOT = /bot|crawl|spider|slurp|headless|curl|wget|python-requests|go-http-client|render/i;

/** A user agent that is a bot, a crawler, a script or the host's own probe, never a visitor. */
export function isBot(userAgent: string | null | undefined): boolean {
  return !userAgent || BOT.test(userAgent);
}

/** Paths the app's own probes and the console use: never counted. */
export function skippedPath(path: string): boolean {
  return (
    path === "/healthz" ||
    path === "/api/health" ||
    path === "/console" ||
    path.startsWith("/console/") ||
    path.startsWith("/api/console")
  );
}

/** Cloudflare's country for the request: two capitals, not XX (unknown) or T1 (Tor). */
export function countryFrom(header: string | null | undefined): string {
  const code = header?.trim() ?? "";
  return /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1" ? code : "Unknown";
}

/** The browser's family, coarse on purpose: with the client key it tells visitors apart. */
export function uaFamily(userAgent: string): string {
  const mobile = /mobile|android|iphone|ipad/i.test(userAgent) ? "mobile" : "desktop";
  const family = /edg\//i.test(userAgent)
    ? "edge"
    : /firefox\//i.test(userAgent)
      ? "firefox"
      : /chrome\/|crios\//i.test(userAgent)
        ? "chrome"
        : /safari\//i.test(userAgent)
          ? "safari"
          : "other";
  return `${family}:${mobile}`;
}

/** A path as the console shows it: the pathname alone, at most 120 characters, or undefined. */
/** A UUID, or a token of 16 characters or more that holds a digit. */
const ID_SEGMENT =
  /^(?=.*\d)[A-Za-z0-9_-]{16,}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizePath(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//")) return undefined;
  const path = raw.split(/[?#]/, 1)[0] ?? "";
  if (!/^\/[A-Za-z0-9/_.~%-]*$/.test(path)) return undefined;
  // A checkout, an order or a product id names one visitor's record: the page is counted, not it.
  const general = path
    .split("/")
    .map((segment) => (ID_SEGMENT.test(segment) ? ":id" : segment))
    .join("/");
  return general.length > PATH_MAX ? general.slice(0, PATH_MAX) : general;
}

export type Activity = { kind: "view" | "ping"; path: string; activeSec: number };

/** The body of POST /api/activity, or undefined: kind, path and activeSec only, nothing else. */
export function parseActivity(body: unknown): Activity | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body)) return undefined;
  const record = body as Record<string, unknown>;
  if (Object.keys(record).some((key) => key !== "kind" && key !== "path" && key !== "activeSec"))
    return undefined;
  if (record.kind !== "view" && record.kind !== "ping") return undefined;
  const path = normalizePath(record.path);
  if (!path) return undefined;
  const seconds = record.activeSec ?? 0;
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return undefined;
  const activeSec = Math.min(ACTIVE_SEC_PER_POST, Math.max(0, Math.round(seconds)));
  return { kind: record.kind, path, activeSec: record.kind === "ping" ? activeSec : 0 };
}

/** Who a request comes from, as the analytics may know it. `client` is already the client key
 *  (an address, or an IPv6 /64); it is hashed here and never stored. */
export type Visit = { client: string; userAgent: string; country: string };

export type DayRow = {
  day: string;
  visitors: number;
  pageviews: number;
  sessions: number;
  totalSessionSec: number;
  medianSessionSec: number;
  txTotal: number;
  txUsers: number;
  /** Visitors who ran 0, 1, 2 to 5, and 6 or more tests that day. */
  buckets: [number, number, number, number];
};

export type AnalyticsReport = {
  rangeDays: number;
  today: string;
  days: DayRow[];
  countries: Array<{ code: string; visitors: number; pageviews: number }>;
  paths: Array<{ path: string; visitors: number; pageviews: number }>;
};

export const RANGES = [7, 30, 90, 365, 730] as const;

export const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[middle] ?? 0)
    : Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}

type VisitorRow = { active_sec: number; pageviews: number; tx_count: number };

export class Analytics {
  private rolledFor = "";

  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
  ) {
    db.exec(ANALYTICS_SCHEMA);
  }

  private today(): string {
    return dayOf(this.now());
  }

  private visitorHash(day: string, visit: Visit): string {
    this.db
      .query("INSERT OR IGNORE INTO analytics_daily_salts (day, salt) VALUES (?, ?)")
      .run(day, randomBytes(32).toString("hex"));
    const row = this.db.query("SELECT salt FROM analytics_daily_salts WHERE day = ?").get(day) as {
      salt: string;
    } | null;
    const key = Buffer.from(row?.salt ?? "", "hex");
    const digest = createHmac("sha256", key)
      .update(`${visit.client}|${uaFamily(visit.userAgent)}`)
      .digest("hex");
    return `hmac-sha256:daily:${digest}`;
  }

  /** The visitor's row for today, made if the day has room; false when it has none. */
  private upsertVisitor(day: string, hash: string, visit: Visit, add: VisitorRow): boolean {
    const known = this.db
      .query("SELECT 1 FROM analytics_daily_visitors WHERE day = ? AND visitor_hash = ?")
      .get(day, hash);
    if (!known) {
      const { total } = this.db
        .query("SELECT count(*) AS total FROM analytics_daily_visitors WHERE day = ?")
        .get(day) as { total: number };
      if (total >= VISITORS_PER_DAY) return false;
    }
    const at = this.now();
    this.db
      .query(
        `INSERT INTO analytics_daily_visitors
           (day, visitor_hash, first_seen_ms, last_seen_ms, active_sec, pageviews, tx_count, country)
         VALUES (?, ?, ?, ?, min(?, ?), ?, ?, ?)
         ON CONFLICT (day, visitor_hash) DO UPDATE SET
           last_seen_ms = excluded.last_seen_ms,
           active_sec = min(?, active_sec + excluded.active_sec),
           pageviews = min(?, pageviews + excluded.pageviews),
           tx_count = min(?, tx_count + excluded.tx_count),
           country = CASE WHEN country = 'Unknown' THEN excluded.country ELSE country END`,
      )
      .run(
        day,
        hash,
        at,
        at,
        ACTIVE_SEC_PER_DAY,
        add.active_sec,
        add.pageviews,
        add.tx_count,
        visit.country,
        ACTIVE_SEC_PER_DAY,
        PAGEVIEWS_PER_VISITOR,
        TESTS_PER_VISITOR,
      );
    return true;
  }

  /** A view or a ping from a browser. False when it is not counted (a bot, a probe, no room). */
  record(visit: Visit, activity: Activity): boolean {
    if (isBot(visit.userAgent) || skippedPath(activity.path)) return false;
    this.rollover();
    const day = this.today();
    const hash = this.visitorHash(day, visit);
    const view = activity.kind === "view";
    const counted = this.upsertVisitor(day, hash, visit, {
      active_sec: activity.activeSec,
      pageviews: view ? 1 : 0,
      tx_count: 0,
    });
    if (!counted || !view) return counted;
    const { paths } = this.db
      .query(
        "SELECT count(*) AS paths FROM analytics_daily_visitor_paths WHERE day = ? AND visitor_hash = ?",
      )
      .get(day, hash) as { paths: number };
    const known = this.db
      .query(
        "SELECT 1 FROM analytics_daily_visitor_paths WHERE day = ? AND visitor_hash = ? AND path = ?",
      )
      .get(day, hash, activity.path);
    if (!known && paths >= PATHS_PER_VISITOR) return true;
    this.db
      .query(
        `INSERT INTO analytics_daily_visitor_paths (day, visitor_hash, path, pageviews)
         VALUES (?, ?, ?, 1)
         ON CONFLICT (day, visitor_hash, path) DO UPDATE SET pageviews = min(?, pageviews + 1)`,
      )
      .run(day, hash, activity.path, PAGEVIEWS_PER_VISITOR);
    return true;
  }

  /** One test (a payment session, a payment, a link) run by the visitor, counted by the server. */
  transaction(visit: Visit): boolean {
    if (isBot(visit.userAgent)) return false;
    this.rollover();
    const day = this.today();
    return this.upsertVisitor(day, this.visitorHash(day, visit), visit, {
      active_sec: 0,
      pageviews: 0,
      tx_count: 1,
    });
  }

  private liveDay(day: string): DayRow | undefined {
    const rows = this.db
      .query("SELECT active_sec, pageviews, tx_count FROM analytics_daily_visitors WHERE day = ?")
      .all(day) as VisitorRow[];
    if (rows.length === 0) return undefined;
    const sessions = rows.filter((row) => row.active_sec > 0);
    const buckets: DayRow["buckets"] = [0, 0, 0, 0];
    for (const row of rows) {
      const tests = row.tx_count;
      buckets[tests === 0 ? 0 : tests === 1 ? 1 : tests <= 5 ? 2 : 3] += 1;
    }
    return {
      day,
      visitors: rows.length,
      pageviews: rows.reduce((sum, row) => sum + row.pageviews, 0),
      sessions: sessions.length,
      totalSessionSec: sessions.reduce((sum, row) => sum + row.active_sec, 0),
      medianSessionSec: median(sessions.map((row) => row.active_sec)),
      txTotal: rows.reduce((sum, row) => sum + row.tx_count, 0),
      txUsers: rows.filter((row) => row.tx_count > 0).length,
      buckets,
    };
  }

  /**
   * Folds every finished day into its totals, then deletes that day's visitors, paths and salt;
   * deletes totals past two years. Runs once a day, on the first write or read after midnight UTC.
   */
  rollover(): void {
    const today = this.today();
    if (this.rolledFor === today) return;
    const finished = this.db
      .query(
        `SELECT day FROM analytics_daily_visitors WHERE day < ?
         UNION SELECT day FROM analytics_daily_visitor_paths WHERE day < ?`,
      )
      .all(today, today) as Array<{ day: string }>;
    const cutoff = dayOf(this.now() - RETENTION_DAYS * DAY_MS);
    this.db.transaction(() => {
      for (const { day } of finished) {
        const totals = this.liveDay(day);
        if (totals) {
          this.db
            .query(
              `INSERT OR REPLACE INTO analytics_daily_stats VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              day,
              totals.visitors,
              totals.pageviews,
              totals.sessions,
              totals.totalSessionSec,
              totals.medianSessionSec,
              totals.txTotal,
              totals.txUsers,
              ...totals.buckets,
            );
          this.db
            .query(
              `INSERT OR REPLACE INTO analytics_daily_countries
               SELECT day, country, count(*), sum(pageviews) FROM analytics_daily_visitors
               WHERE day = ? GROUP BY country`,
            )
            .run(day);
        }
        this.db
          .query(
            `INSERT OR REPLACE INTO analytics_daily_paths
             SELECT day, path, count(*), sum(pageviews) FROM analytics_daily_visitor_paths
             WHERE day = ? GROUP BY path`,
          )
          .run(day);
      }
      this.db.query("DELETE FROM analytics_daily_visitors WHERE day < ?").run(today);
      this.db.query("DELETE FROM analytics_daily_visitor_paths WHERE day < ?").run(today);
      this.db.query("DELETE FROM analytics_daily_salts WHERE day < ?").run(today);
      for (const table of [
        "analytics_daily_stats",
        "analytics_daily_countries",
        "analytics_daily_paths",
      ])
        this.db.query(`DELETE FROM ${table} WHERE day < ?`).run(cutoff);
    })();
    this.rolledFor = today;
  }

  /** The console's view of the last `rangeDays` days, today's live numbers included. */
  report(rangeDays: number): AnalyticsReport {
    this.rollover();
    const range = Math.min(RETENTION_DAYS, Math.max(1, Math.round(rangeDays) || 1));
    const today = this.today();
    const from = dayOf(this.now() - (range - 1) * DAY_MS);
    const stored = new Map<string, DayRow>();
    const rows = this.db
      .query("SELECT * FROM analytics_daily_stats WHERE day >= ? AND day < ?")
      .all(from, today) as Array<Record<string, number | string>>;
    for (const row of rows) {
      stored.set(String(row.day), {
        day: String(row.day),
        visitors: Number(row.unique_visitors),
        pageviews: Number(row.pageviews),
        sessions: Number(row.sessions_count),
        totalSessionSec: Number(row.total_session_sec),
        medianSessionSec: Number(row.median_session_sec),
        txTotal: Number(row.tx_total),
        txUsers: Number(row.tx_users),
        buckets: [
          Number(row.tx_bucket_0),
          Number(row.tx_bucket_1),
          Number(row.tx_bucket_2_5),
          Number(row.tx_bucket_6p),
        ],
      });
    }
    const live = this.liveDay(today);
    if (live) stored.set(today, live);
    const days: DayRow[] = [];
    for (let index = range - 1; index >= 0; index -= 1) {
      const day = dayOf(this.now() - index * DAY_MS);
      days.push(
        stored.get(day) ?? {
          day,
          visitors: 0,
          pageviews: 0,
          sessions: 0,
          totalSessionSec: 0,
          medianSessionSec: 0,
          txTotal: 0,
          txUsers: 0,
          buckets: [0, 0, 0, 0],
        },
      );
    }
    return {
      rangeDays: range,
      today,
      days,
      countries: this.ranked(
        `SELECT country_code AS key, unique_visitors AS visitors, pageviews FROM analytics_daily_countries
         WHERE day >= ? AND day < ?
         UNION ALL
         SELECT country, count(*), sum(pageviews) FROM analytics_daily_visitors WHERE day = ?
         GROUP BY country`,
        from,
        today,
      ).map(({ key, visitors, pageviews }) => ({ code: key, visitors, pageviews })),
      paths: this.ranked(
        `SELECT path AS key, unique_visitors AS visitors, pageviews FROM analytics_daily_paths
         WHERE day >= ? AND day < ?
         UNION ALL
         SELECT path, count(*), sum(pageviews) FROM analytics_daily_visitor_paths WHERE day = ?
         GROUP BY path`,
        from,
        today,
      )
        .slice(0, 20)
        .map(({ key, visitors, pageviews }) => ({ path: key, visitors, pageviews })),
    };
  }

  private ranked(sql: string, from: string, today: string) {
    const totals = new Map<string, { visitors: number; pageviews: number }>();
    const rows = this.db.query(sql).all(from, today, today) as Array<{
      key: string;
      visitors: number;
      pageviews: number;
    }>;
    for (const row of rows) {
      const sum = totals.get(row.key) ?? { visitors: 0, pageviews: 0 };
      sum.visitors += Number(row.visitors);
      sum.pageviews += Number(row.pageviews);
      totals.set(row.key, sum);
    }
    return [...totals.entries()]
      .map(([key, sum]) => ({ key, ...sum }))
      .sort((a, b) => b.visitors - a.visitors || b.pageviews - a.pageviews);
  }
}
