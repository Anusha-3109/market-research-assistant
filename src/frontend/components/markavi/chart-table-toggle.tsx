"use client";

import { BarChart3, Table2 } from "lucide-react";
import { useState } from "react";

/** Shows one of two views of the same numbers, a chart or a table; the chart first unless `initial` says the table. */
export function ChartTableToggle({
  chart,
  table,
  labels,
  initial = "chart",
}: {
  chart: React.ReactNode;
  table: React.ReactNode;
  labels: { chart: string; table: string };
  initial?: "chart" | "table";
}) {
  const [view, setView] = useState<"chart" | "table">(initial);
  const button = (v: "chart" | "table", Icon: typeof BarChart3) => (
    <button
      type="button"
      aria-pressed={view === v}
      onClick={() => setView(v)}
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${view === v ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {labels[v]}
    </button>
  );
  return (
    <div>
      <div className="mb-4 inline-flex gap-0.5 rounded-lg bg-muted p-[3px]">
        {button("chart", BarChart3)}
        {button("table", Table2)}
      </div>
      {view === "chart" ? chart : table}
    </div>
  );
}
