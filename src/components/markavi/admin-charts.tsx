"use client";

import { useId, useState, type ReactNode } from "react";
import { useT } from "@/components/i18n-provider";

/**
 * Small charts for the owner's dashboard, drawn with plain HTML and SVG (no
 * chart library). Every chart can be shown as a table instead.
 */

export interface Series {
  key: string;
  label: string;
  color: string;
  /** Drawn dashed (lines only). */
  dashed?: boolean;
}

export interface TableData {
  columns: string[];
  rows: (string | number)[][];
}

export function Legend({ series }: { series: Series[] }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block size-2.5 rounded-sm" style={s.dashed ? { border: `2px dashed ${s.color}` } : { background: s.color }} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

export function DataTable({ table }: { table: TableData }) {
  const t = useT();
  if (table.rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{t("dash.nothingYet")}</p>;
  return (
    <div className="max-h-56 overflow-auto">
      <table className="w-full text-xs tabular-nums">
        <thead className="sticky top-0 bg-card">
          <tr>
            {table.columns.map((c, i) => (
              <th key={c} scope="col" className={`border-b px-1 py-1 font-medium ${i === 0 ? "text-left" : "text-right"}`}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) => (
                <td key={i} className={`border-b border-border/60 px-1 py-1 ${i === 0 ? "text-left" : "text-right"}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A card with a title, an optional legend, the chart, and a "Show table" switch. */
export function ChartCard({ title, series, table, note, children }: { title: string; series?: Series[]; table?: TableData; note?: string; children: ReactNode }) {
  const t = useT();
  const id = useId();
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className="min-w-0 rounded-xl border bg-card p-4 shadow-sm">
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{title}</span>
        {table && (
          <label htmlFor={id} className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
            <input id={id} type="checkbox" checked={asTable} onChange={(e) => setAsTable(e.target.checked)} className="size-3.5 accent-foreground" />
            {t("dash.showTable")}
          </label>
        )}
      </figcaption>
      {series && !asTable && (
        <div className="mb-2">
          <Legend series={series} />
        </div>
      )}
      {asTable && table ? <DataTable table={table} /> : children}
      {note && <p className="mt-2 text-xs text-muted-foreground">{note}</p>}
    </figure>
  );
}

/** Which x labels to show: about six, evenly spread, always the last. */
function labelIndexes(n: number): Set<number> {
  const step = Math.max(1, Math.ceil(n / 6));
  const shown = new Set<number>();
  for (let i = n - 1; i >= 0; i -= step) shown.add(i);
  return shown;
}

function XLabels({ labels }: { labels: string[] }) {
  const shown = labelIndexes(labels.length);
  return (
    <div className="mt-1 flex gap-px text-[10px] text-muted-foreground" aria-hidden="true">
      {labels.map((l, i) => (
        <span key={i} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">
          {shown.has(i) ? l : ""}
        </span>
      ))}
    </div>
  );
}

/** Bars per day (or week), stacked by series. values[i][s] is bucket i, series s. */
export function StackedBars({ labels, series, values, format = String, label }: { labels: string[]; series: Series[]; values: number[][]; format?: (n: number) => string; label: string }) {
  const totals = values.map((row) => row.reduce((a, b) => a + b, 0));
  const max = Math.max(...totals, 0);
  return (
    <div role="img" aria-label={label}>
      <div className="relative">
        <span className="absolute -top-1 left-0 text-[10px] text-muted-foreground tabular-nums">{max > 0 ? format(max) : ""}</span>
        <div className="flex h-40 items-end gap-px border-b pt-3">
          {values.map((row, i) => (
            <div
              key={i}
              className="flex h-full min-w-0 flex-1 flex-col-reverse"
              title={`${labels[i]}: ${series.map((s, k) => `${s.label} ${format(row[k])}`).join(", ")}`}
            >
              {row.map((v, k) =>
                v > 0 ? <span key={k} className="block w-full first:rounded-b-none last:rounded-t-sm" style={{ height: `${(v / (max || 1)) * 100}%`, background: series[k].color }} /> : null,
              )}
            </div>
          ))}
        </div>
      </div>
      <XLabels labels={labels} />
    </div>
  );
}

/** Lines per day (or week); a missing value (null) leaves a gap. values[i][s] is bucket i, series s. */
export function LineChart({ labels, series, values, unit, label }: { labels: string[]; series: Series[]; values: (number | null)[][]; unit: string; label: string }) {
  const W = 600;
  const H = 160;
  const max = Math.max(...values.flat().map((v) => v ?? 0), 0) * 1.1 || 1;
  const x = (i: number) => (labels.length <= 1 ? W / 2 : (i / (labels.length - 1)) * W);
  const y = (v: number) => H - (v / max) * H;
  const path = (k: number) => {
    let d = "";
    let open = false;
    values.forEach((row, i) => {
      const v = row[k];
      if (v === null) {
        open = false;
        return;
      }
      // A point alone still shows: a zero-length segment with a round cap.
      d += open ? ` L${x(i)},${y(v)}` : ` M${x(i)},${y(v)} h0.01`;
      open = true;
    });
    return d.trim();
  };
  return (
    <div role="img" aria-label={label}>
      <div className="relative h-40 border-b pt-3">
        <span className="absolute -top-1 left-0 text-[10px] text-muted-foreground tabular-nums">
          {max > 1 ? `${(max / 1.1).toFixed(1)} ${unit}` : ""}
        </span>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full overflow-visible" aria-hidden="true">
          {series.map((s, k) => (
            <path
              key={s.key}
              d={path(k)}
              fill="none"
              stroke={s.color}
              strokeWidth={s.dashed ? 2 : 2.5}
              strokeDasharray={s.dashed ? "6 5" : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      </div>
      <XLabels labels={labels} />
    </div>
  );
}

/** Horizontal bars, largest first; the failed part is drawn red at the end of each bar. */
export function HBars({ rows, failedLabel }: { rows: { label: string; value: number; failed?: number }[]; failedLabel: string }) {
  const t = useT();
  const max = Math.max(...rows.map((r) => r.value), 1);
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{t("dash.nothingYet")}</p>;
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,11.5rem)_minmax(0,1fr)_auto] items-center gap-2 text-xs">
          <span className="truncate" title={r.label}>
            {r.label}
          </span>
          <span className="flex h-3 overflow-hidden rounded-sm bg-muted" aria-hidden="true">
            <span style={{ width: `${((r.value - (r.failed ?? 0)) / max) * 100}%`, background: "#2a78d6" }} />
            {r.failed ? <span style={{ width: `${(r.failed / max) * 100}%`, background: "#e34948" }} /> : null}
          </span>
          <span className="tabular-nums text-muted-foreground">
            {r.value}
            {r.failed ? <span className="sr-only">, {failedLabel} {r.failed}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
