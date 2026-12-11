"use client";
// Spec: knowledge/components/ui-package.md
// The console's charts (ADR-036), in SVG with no library. Each is drawn at its box's measured
// width; the point being read shows in a readout line above the plot, so no tooltip floats over
// the data and none needs an inline position. Pointer and arrow keys move it; the daily table
// carries every value without either.
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { type ConsoleDay, compact, shortDay, ticks } from "./console-figures.ts";

const HEIGHT = 180;
const PAD = { top: 10, right: 14, bottom: 24, left: 44 };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry?.contentRect.width ?? 0)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/** The day under the pointer or the keys; the latest day until either moves it. */
function useActive(count: number) {
  const [active, setActive] = useState<number>();
  const index = Math.min(active ?? count - 1, count - 1);
  const onKeyDown = (event: KeyboardEvent) => {
    const moves: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      Home: 0,
      End: count - 1,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    setActive(Math.min(count - 1, Math.max(0, moves[event.key] ?? index)));
  };
  return { index, setActive, onKeyDown };
}

export type Series = {
  name: string;
  /** 1 or 2: the token the line wears, --color-chart-1 or --color-chart-2. */
  slot: 1 | 2;
  value: (day: ConsoleDay) => number;
  format?: (value: number) => string;
};

function Frame(props: {
  title: string;
  readout: string;
  legend?: Series[];
  empty: boolean;
  emptyText: string;
  children: ReactNode;
}) {
  return (
    <section className="console-chart" aria-label={props.title}>
      <header className="console-chart__head">
        <h3>{props.title}</h3>
        {props.legend && props.legend.length > 1 && (
          <ul className="console-legend">
            {props.legend.map((series) => (
              <li key={series.name}>
                <span className={`console-key console-key--${series.slot}`} aria-hidden="true" />
                {series.name}
              </li>
            ))}
          </ul>
        )}
      </header>
      <p className="console-chart__readout" aria-live="polite">
        {props.empty ? " " : props.readout}
      </p>
      {props.empty ? <p className="console-chart__empty">{props.emptyText}</p> : props.children}
    </section>
  );
}

function YAxis({
  values,
  y,
  width,
}: {
  values: number[];
  y: (v: number) => number;
  width: number;
}) {
  return (
    <g className="console-axis">
      {values.map((value) => (
        <g key={value}>
          <line x1={PAD.left} x2={width - PAD.right} y1={y(value)} y2={y(value)} />
          <text x={PAD.left - 8} y={y(value)} dy="0.32em" textAnchor="end">
            {compact(value)}
          </text>
        </g>
      ))}
    </g>
  );
}

function XLabels({
  days,
  x,
  width,
}: {
  days: ConsoleDay[];
  x: (i: number) => number;
  width: number;
}) {
  const last = days.length - 1;
  const shown =
    width > 420 && last > 2 ? [0, Math.floor(last / 2), last] : last > 0 ? [0, last] : [0];
  return (
    <g className="console-axis">
      {shown.map((i, n) => (
        <text
          key={i}
          x={x(i)}
          y={HEIGHT - 6}
          textAnchor={n === 0 && shown.length > 1 ? "start" : i === last ? "end" : "middle"}
        >
          {shortDay(days[i]?.day ?? "")}
        </text>
      ))}
    </g>
  );
}

/** One or two lines over the days, on one axis. */
export function LineChart(props: { title: string; days: ConsoleDay[]; series: Series[] }) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const { days, series } = props;
  const { index, setActive, onKeyDown } = useActive(days.length);
  const max = Math.max(0, ...days.flatMap((day) => series.map((s) => s.value(day))));
  const axis = ticks(max);
  const top = axis.at(-1) ?? 1;
  const plot = Math.max(1, width - PAD.left - PAD.right);
  const step = days.length > 1 ? plot / (days.length - 1) : 0;
  const x = (i: number) => PAD.left + (days.length > 1 ? i * step : plot / 2);
  const y = (v: number) => PAD.top + (1 - v / top) * (HEIGHT - PAD.top - PAD.bottom);
  const day = days[index];
  const readout = day
    ? `${shortDay(day.day)} · ${series
        .map((s) => `${s.name} ${(s.format ?? compact)(s.value(day))}`)
        .join(" · ")}`
    : "";
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const i = step ? Math.round((event.clientX - box.left - PAD.left) / step) : 0;
    setActive(Math.min(days.length - 1, Math.max(0, i)));
  };
  return (
    <Frame
      title={props.title}
      readout={readout}
      legend={series}
      empty={max === 0}
      emptyText="Nothing counted in this range yet."
    >
      {/* A slider over the days: arrow keys move it, the readout and aria-valuetext say the
          day, and the drawing itself is hidden from screen readers. */}
      <div
        ref={ref}
        className="console-chart__plot"
        role="slider"
        tabIndex={0}
        aria-label={props.title}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, days.length - 1)}
        aria-valuenow={index}
        aria-valuetext={readout}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT} aria-hidden="true">
            <YAxis values={axis} y={y} width={width} />
            <XLabels days={days} x={x} width={width} />
            {day && (
              <line
                className="console-crosshair"
                x1={x(index)}
                x2={x(index)}
                y1={PAD.top}
                y2={HEIGHT - PAD.bottom}
              />
            )}
            {series.map((s) => (
              <path
                key={s.name}
                className={`console-line console-line--${s.slot}`}
                d={days.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(s.value(d))}`).join("")}
              />
            ))}
            {day &&
              series.map((s) => (
                <circle
                  key={s.name}
                  className={`console-dot console-dot--${s.slot}`}
                  cx={x(index)}
                  cy={y(s.value(day))}
                  r={4}
                />
              ))}
          </svg>
        )}
      </div>
    </Frame>
  );
}

/** One column a day, from a single baseline. */
export function ColumnChart(props: {
  title: string;
  days: ConsoleDay[];
  value: (day: ConsoleDay) => number;
  unit: string;
}) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const { days } = props;
  const { index, setActive, onKeyDown } = useActive(days.length);
  const max = Math.max(0, ...days.map(props.value));
  const axis = ticks(max);
  const top = axis.at(-1) ?? 1;
  const plot = Math.max(1, width - PAD.left - PAD.right);
  const band = plot / Math.max(1, days.length);
  const bar = Math.max(1, Math.min(24, band - 2));
  const x = (i: number) => PAD.left + i * band + band / 2;
  const base = HEIGHT - PAD.bottom;
  const y = (v: number) => PAD.top + (1 - v / top) * (base - PAD.top);
  const day = days[index];
  const readout = day ? `${shortDay(day.day)} · ${props.unit} ${compact(props.value(day))}` : "";
  const column = (i: number, value: number) => {
    const left = x(i) - bar / 2;
    const h = base - y(value);
    const r = Math.min(4, bar / 2, h);
    if (h <= 0) return "";
    // A rounded data end and a square baseline.
    return `M${left},${base}V${base - h + r}Q${left},${base - h} ${left + r},${base - h}H${left + bar - r}Q${left + bar},${base - h} ${left + bar},${base - h + r}V${base}Z`;
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const i = Math.floor((event.clientX - box.left - PAD.left) / band);
    setActive(Math.min(days.length - 1, Math.max(0, i)));
  };
  return (
    <Frame
      title={props.title}
      readout={readout}
      empty={max === 0}
      emptyText="No test in this range yet."
    >
      {/* A slider over the days: arrow keys move it, the readout and aria-valuetext say the
          day, and the drawing itself is hidden from screen readers. */}
      <div
        ref={ref}
        className="console-chart__plot"
        role="slider"
        tabIndex={0}
        aria-label={props.title}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, days.length - 1)}
        aria-valuenow={index}
        aria-valuetext={readout}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT} aria-hidden="true">
            <YAxis values={axis} y={y} width={width} />
            <XLabels days={days} x={x} width={width} />
            {days.map((d, i) => (
              <path
                key={d.day}
                className={i === index ? "console-column is-active" : "console-column"}
                d={column(i, props.value(d))}
              />
            ))}
          </svg>
        )}
      </div>
    </Frame>
  );
}

export type BarRow = { key: string; label: string; value: number };

/** Ranked horizontal bars: a name, the bar, its count and its share of the whole. */
export function BarList(props: {
  title: string;
  rows: BarRow[];
  total: number;
  emptyText: string;
  note?: string;
}) {
  const top = Math.max(1, ...props.rows.map((row) => row.value));
  return (
    <section className="console-chart" aria-label={props.title}>
      <header className="console-chart__head">
        <h3>{props.title}</h3>
      </header>
      {props.note && <p className="console-chart__readout">{props.note}</p>}
      {props.rows.length === 0 ? (
        <p className="console-chart__empty">{props.emptyText}</p>
      ) : (
        <ol className="console-bars">
          {props.rows.map((row) => {
            const width = (row.value / top) * 100;
            const share = props.total ? Math.round((row.value / props.total) * 100) : 0;
            return (
              <li key={row.key}>
                <span className="console-bars__label">{row.label}</span>
                <svg className="console-bars__bar" aria-hidden="true" height="10">
                  <rect className="console-bar" height="10" rx="4" width={`${width}%`} />
                  {/* Covers the rounded corners at the baseline, so only the data end is round. */}
                  <rect className="console-bar" height="10" width={`${Math.min(width, 2)}%`} />
                </svg>
                <span className="console-bars__value">{compact(row.value)}</span>
                <span className="console-bars__share">{share}%</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
