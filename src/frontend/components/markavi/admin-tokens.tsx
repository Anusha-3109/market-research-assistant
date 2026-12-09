"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import { DataTable } from "@/frontend/components/markavi/admin-charts";
import type { TokenTracker } from "@/backend/admin/tokens";
import { RANGES, type Range } from "@/backend/admin/dashboard";
import { localeOf } from "@/backend/i18n/languages";

/** Settings, Admin, Analytics (the owner only): Claude tokens and cost per day and model, from the app's own records. */
export function AdminTokens() {
  const { t, language } = useI18n();
  const [range, setRange] = useState<Range>(30);
  const [data, setData] = useState<TokenTracker | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/admin/tokens?range=${range}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((json: { tokens: TokenTracker }) => {
        if (!live) return;
        setData(json.tokens);
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [range]);

  const locale = localeOf(language);
  const num = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 0 });
  const money = (n: number) => `$${n.toFixed(n > 0 && n < 0.1 ? 3 : 2)}`;

  return (
    <section className="surface-card space-y-4 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-medium">{t("tok.title")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("tok.intro")}</p>
        </div>
        <div className="flex gap-1" role="group" aria-label={t("dash.range")}>
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              aria-pressed={r === range}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${r === range ? "bg-primary text-primary-foreground" : "border hover:bg-muted"}`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {failed && <p className="text-sm text-muted-foreground">{t("dash.failed")}</p>}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="stat-tile p-3">
              <p className="text-xs text-muted-foreground">{t("tok.calls")}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{num(data.totals.calls)}</p>
            </div>
            <div className="stat-tile p-3">
              <p className="text-xs text-muted-foreground">{t("tok.input")}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{num(data.totals.inputTokens)}</p>
            </div>
            <div className="stat-tile p-3">
              <p className="text-xs text-muted-foreground">{t("tok.output")}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{num(data.totals.outputTokens)}</p>
            </div>
            <div className="stat-tile p-3">
              <p className="text-xs text-muted-foreground">{t("tok.cost")}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{money(data.totals.costUsd)}</p>
            </div>
          </div>

          <DataTable
            table={{
              columns: [t("tok.day"), t("tok.model"), t("tok.calls"), t("tok.input"), t("tok.output"), t("tok.cost")],
              rows: data.days.map((d) => [d.day, d.model, num(d.calls), num(d.inputTokens), num(d.outputTokens), money(d.costUsd)]),
            }}
          />
        </>
      )}
    </section>
  );
}
