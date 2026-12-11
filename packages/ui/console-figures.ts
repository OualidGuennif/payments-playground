// Spec: knowledge/components/ui-package.md
// The console's analytics, as numbers a page can draw (ADR-036): the KPIs of a range, clean axis
// ticks, durations in words, country names and flags, and the CSV of the daily rows. Pure: the
// agentic store keeps a copy of everything below this header, held equal by console-figures.test.ts.

export type ConsoleDay = {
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

export type ConsoleReport = {
  rangeDays: number;
  today: string;
  days: ConsoleDay[];
  countries: Array<{ code: string; visitors: number; pageviews: number }>;
  paths: Array<{ path: string; visitors: number; pageviews: number }>;
  /** An app's own counts, such as digital's likes and new feedback. */
  figures?: Record<string, number>;
};

export const RANGE_CHOICES = [
  { days: 7, label: "7d" },
  { days: 30, label: "30d" },
  { days: 90, label: "90d" },
  { days: 365, label: "1y" },
  { days: 730, label: "2y" },
] as const;

export const BUCKET_LABELS = ["0", "1", "2–5", "6+"] as const;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle] ?? 0;
  return sorted.length % 2 ? high : Math.round(((sorted[middle - 1] ?? high) + high) / 2);
}

export type Kpis = {
  visitors: number;
  pageviews: number;
  avgSessionSec: number;
  /** The median of the days' medians: a day keeps no single session once it is folded. */
  medianSessionSec: number;
  tests: number;
  testsPerVisitor: number;
  testsPerTester: number;
  buckets: [number, number, number, number];
};

/** A range's headline numbers. Visitors are the sum of each day's unique visitors: a visitor's
 *  daily hash cannot be linked across days, by design. */
export function kpis(days: ConsoleDay[]): Kpis {
  const visitors = sum(days.map((day) => day.visitors));
  const sessions = sum(days.map((day) => day.sessions));
  const tests = sum(days.map((day) => day.txTotal));
  const testers = sum(days.map((day) => day.txUsers));
  const buckets = days.reduce<[number, number, number, number]>(
    (total, day) => [
      total[0] + day.buckets[0],
      total[1] + day.buckets[1],
      total[2] + day.buckets[2],
      total[3] + day.buckets[3],
    ],
    [0, 0, 0, 0],
  );
  return {
    visitors,
    pageviews: sum(days.map((day) => day.pageviews)),
    avgSessionSec: sessions
      ? Math.round(sum(days.map((day) => day.totalSessionSec)) / sessions)
      : 0,
    medianSessionSec: median(
      days.filter((day) => day.sessions > 0).map((day) => day.medianSessionSec),
    ),
    tests,
    testsPerVisitor: visitors ? tests / visitors : 0,
    testsPerTester: testers ? tests / testers : 0,
    buckets,
  };
}

/** Round ticks from 0 to at least `max`: steps of 1, 2 or 5 times a power of ten, and never under
 *  one, since every figure the console draws is a count or whole seconds. */
export function ticks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = Math.max(1, max / count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((value) => value >= raw) ?? raw;
  const top = Math.ceil(max / step) * step;
  const values: number[] = [];
  for (let value = 0; value <= top + step / 2; value += step)
    values.push(Math.round(value * 1e6) / 1e6);
  return values;
}

/** 1,284 in full under 10,000, then 12.9K or 4.2M. */
export function compact(value: number): string {
  if (Math.abs(value) < 10_000) return Math.round(value).toLocaleString("en-US");
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}

/** "45 s", "4 min 12 s", "2 h 05 min". */
export function duration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} s`;
  if (total < 3600) return `${Math.floor(total / 60)} min ${String(total % 60).padStart(2, "0")} s`;
  return `${Math.floor(total / 3600)} h ${String(Math.floor((total % 3600) / 60)).padStart(2, "0")} min`;
}

/** The flag of a two-letter code, or a globe for "Unknown". */
export function flag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "🌐";
  return String.fromCodePoint(...[...code].map((letter) => 0x1f1a5 + letter.charCodeAt(0)));
}

let names: Intl.DisplayNames | undefined;

export function countryName(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "Unknown";
  try {
    names ??= new Intl.DisplayNames(["en"], { type: "region" });
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

/** "12 Dec" from "2026-12-12", read in UTC like the days themselves. */
export function shortDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export const CSV_HEADER =
  "day,visitors,pageviews,sessions,avg_session_sec,median_session_sec,tests,testers,visitors_0_tests,visitors_1_test,visitors_2_5_tests,visitors_6_plus_tests";

/** The daily rows as CSV, oldest first. Every cell is a date or a number, so no cell can start
 *  a spreadsheet formula. */
export function toCsv(days: ConsoleDay[]): string {
  const rows = days.map((day) =>
    [
      day.day,
      day.visitors,
      day.pageviews,
      day.sessions,
      day.sessions ? Math.round(day.totalSessionSec / day.sessions) : 0,
      day.medianSessionSec,
      day.txTotal,
      day.txUsers,
      ...day.buckets,
    ].join(","),
  );
  return `${[CSV_HEADER, ...rows].join("\n")}\n`;
}

/** One page of rows, newest first, and how many pages there are. */
export function pageOf<T>(rows: T[], page: number, size: number): { rows: T[]; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(0, page), pages - 1);
  return { rows: rows.slice(current * size, current * size + size), pages };
}
