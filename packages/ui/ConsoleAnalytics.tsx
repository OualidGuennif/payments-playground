"use client";
// Spec: knowledge/components/ui-package.md
// The console's Analytics view (ADR-036): one range for everything below it, the KPIs, four
// charts, the top pages and the daily table with its CSV. The agentic store keeps a copy of
// everything below the imports, held equal by packages/ui/console-figures.test.ts.
import { useCallback, useEffect, useState } from "react";
import { BarList, type BarRow, ColumnChart, LineChart } from "./ConsoleCharts.tsx";
import {
  BUCKET_LABELS,
  type ConsoleReport,
  compact,
  countryName,
  duration,
  flag,
  kpis,
  pageOf,
  RANGE_CHOICES,
  shortDay,
  toCsv,
} from "./console-figures.ts";

export type LoadReport = (rangeDays: number) => Promise<{ data?: ConsoleReport; error?: string }>;

/** The names of the figures an app adds to the KPIs. */
const FIGURE_LABELS: Record<string, string> = { likes: "Likes", newFeedback: "New feedback" };
const COUNTRIES_SHOWN = 10;
const PAGE_SIZE = 10;

function Tile(props: { label: string; value: string; note?: string }) {
  return (
    <div className="console-tile">
      <p className="console-tile__label">{props.label}</p>
      <p className="console-tile__value">{props.value}</p>
      {props.note && <p className="console-tile__note">{props.note}</p>}
    </div>
  );
}

function countryRows(report: ConsoleReport): BarRow[] {
  const rows = report.countries.map((country) => ({
    key: country.code,
    label: `${flag(country.code)} ${countryName(country.code)}`,
    value: country.visitors,
  }));
  if (rows.length <= COUNTRIES_SHOWN) return rows;
  const rest = rows.slice(COUNTRIES_SHOWN - 1);
  return [
    ...rows.slice(0, COUNTRIES_SHOWN - 1),
    {
      key: "other",
      label: `Other countries (${rest.length})`,
      value: rest.reduce((total, row) => total + row.value, 0),
    },
  ];
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function ConsoleAnalytics(props: { load: LoadReport; app: string }) {
  const { load, app } = props;
  const [range, setRange] = useState(30);
  const [report, setReport] = useState<ConsoleReport>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const fetchRange = useCallback(
    async (days: number) => {
      setLoading(true);
      const answer = await load(days).catch(() => ({ data: undefined, error: "No answer." }));
      setLoading(false);
      if (answer.data) {
        setReport(answer.data);
        setError(undefined);
        setPage(0);
      } else setError(answer.error ?? "The analytics could not be read.");
    },
    [load],
  );
  useEffect(() => {
    void fetchRange(range);
  }, [fetchRange, range]);

  if (!report)
    return error ? (
      <p className="console-error" role="alert">
        {error}
      </p>
    ) : (
      <p className="console-muted">Loading the analytics…</p>
    );

  const figures = kpis(report.days);
  const countriesTotal = report.countries.reduce((total, country) => total + country.visitors, 0);
  const newestFirst = [...report.days].reverse();
  const table = pageOf(newestFirst, page, PAGE_SIZE);
  const testers = figures.buckets[1] + figures.buckets[2] + figures.buckets[3];
  return (
    <div className={loading ? "console-analytics is-loading" : "console-analytics"}>
      <div className="console-filters">
        <fieldset className="console-ranges">
          <legend>Range</legend>
          {RANGE_CHOICES.map((choice) => (
            <button
              key={choice.days}
              type="button"
              aria-pressed={range === choice.days}
              onClick={() => setRange(choice.days)}
            >
              {choice.label}
            </button>
          ))}
        </fieldset>
        <button
          type="button"
          className="console-button"
          onClick={() =>
            download(
              `${app}-analytics-${report.rangeDays}d-${report.today}.csv`,
              toCsv(report.days),
            )
          }
        >
          Download CSV
        </button>
      </div>
      {error && (
        <p className="console-error" role="alert">
          {error}
        </p>
      )}
      <div className="console-tiles">
        <Tile
          label="Unique visitors"
          value={compact(figures.visitors)}
          note="Summed by day: a visitor is not followed from one day to the next"
        />
        <Tile label="Pageviews" value={compact(figures.pageviews)} />
        <Tile
          label="Session, average"
          value={duration(figures.avgSessionSec)}
          note={`Median ${duration(figures.medianSessionSec)}`}
        />
        <Tile
          label="Tests per visitor"
          value={figures.testsPerVisitor.toFixed(2)}
          note={`${figures.testsPerTester.toFixed(2)} per visitor who ran one`}
        />
        <Tile label="Total tests" value={compact(figures.tests)} />
        {Object.entries(report.figures ?? {}).map(([key, value]) => (
          <Tile key={key} label={FIGURE_LABELS[key] ?? key} value={compact(value)} />
        ))}
      </div>
      <div className="console-charts">
        <LineChart
          title="Visitors and pageviews"
          days={report.days}
          series={[
            { name: "Visitors", slot: 1, value: (day) => day.visitors },
            { name: "Pageviews", slot: 2, value: (day) => day.pageviews },
          ]}
        />
        <LineChart
          title="Session length, in seconds"
          days={report.days}
          series={[
            {
              name: "Average",
              slot: 1,
              value: (day) => (day.sessions ? Math.round(day.totalSessionSec / day.sessions) : 0),
              format: duration,
            },
            { name: "Median", slot: 2, value: (day) => day.medianSessionSec, format: duration },
          ]}
        />
        <ColumnChart
          title="Tests per day"
          days={report.days}
          value={(day) => day.txTotal}
          unit="Tests"
        />
        <BarList
          title="Visitors by tests run"
          rows={BUCKET_LABELS.map((label, i) => ({
            key: label,
            label: `${label} ${label === "1" ? "test" : "tests"}`,
            value: figures.buckets[i] ?? 0,
          }))}
          total={figures.buckets.reduce((total, value) => total + value, 0)}
          emptyText="No visitor in this range yet."
          note={`${compact(testers)} visitors ran at least one test`}
        />
        <BarList
          title="Visitors by country"
          rows={countryRows(report)}
          total={countriesTotal}
          emptyText="No visitor in this range yet."
          note="From the host's country header; Unknown when it sent none"
        />
        <section className="console-chart" aria-label="Top pages">
          <header className="console-chart__head">
            <h3>Top pages</h3>
          </header>
          {report.paths.length === 0 ? (
            <p className="console-chart__empty">No page viewed in this range yet.</p>
          ) : (
            <table className="console-paths">
              <thead>
                <tr>
                  <th scope="col">Page</th>
                  <th scope="col">Visitors</th>
                  <th scope="col">Views</th>
                </tr>
              </thead>
              <tbody>
                {report.paths.map((row) => (
                  <tr key={row.path}>
                    <td>
                      <code>{row.path}</code>
                    </td>
                    <td>{compact(row.visitors)}</td>
                    <td>{compact(row.pageviews)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
      <section className="console-days" aria-label="Day by day">
        <h3>Day by day</h3>
        <table className="console-table">
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Visitors</th>
              <th scope="col">Pageviews</th>
              <th scope="col">Sessions</th>
              <th scope="col">Average</th>
              <th scope="col">Median</th>
              <th scope="col">Tests</th>
              <th scope="col">Testers</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((day) => (
              <tr key={day.day}>
                <th scope="row" data-label="Day">
                  {shortDay(day.day)}
                  {day.day === report.today ? " (today)" : ""}
                </th>
                <td data-label="Visitors">{compact(day.visitors)}</td>
                <td data-label="Pageviews">{compact(day.pageviews)}</td>
                <td data-label="Sessions">{compact(day.sessions)}</td>
                <td data-label="Average">
                  {duration(day.sessions ? day.totalSessionSec / day.sessions : 0)}
                </td>
                <td data-label="Median">{duration(day.medianSessionSec)}</td>
                <td data-label="Tests">{compact(day.txTotal)}</td>
                <td data-label="Testers">{compact(day.txUsers)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <nav className="console-pager" aria-label="Pages of days">
          <button
            type="button"
            className="console-button"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            Newer
          </button>
          <span>
            Page {Math.min(page, table.pages - 1) + 1} of {table.pages}
          </span>
          <button
            type="button"
            className="console-button"
            disabled={page >= table.pages - 1}
            onClick={() => setPage(page + 1)}
          >
            Older
          </button>
        </nav>
      </section>
    </div>
  );
}
