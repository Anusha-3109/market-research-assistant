"use client";

import { useI18n } from "@/components/i18n-provider";
import type { AdminStats } from "@/lib/admin/stats";

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-lg bg-muted/60 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

/** Settings, Admin (the owner only): today's cost and answers, the week's saved reports and active accounts, and cost per day. */
export function AdminDashboard({ stats }: { stats: AdminStats }) {
  const { t, language } = useI18n();
  const money = (n: number) => `$${n.toFixed(n > 0 && n < 0.1 ? 3 : 2)}`;
  const max = Math.max(...stats.perDay.map((d) => d.costUsd), 0.0001);
  const weekday = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(language === "de" ? "de-DE" : "en-GB", { weekday: "short", timeZone: "UTC" });
  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <h2 className="font-medium">{t("admin.title")}</h2>
      <p className="mt-1 mb-4 text-sm text-muted-foreground">{t("admin.intro")}</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={t("admin.costToday")} value={money(stats.costToday)} note={t("admin.cost7", { cost: money(stats.cost7Days) })} />
        <Tile
          label={t("admin.answersToday")}
          value={String(stats.runsToday + stats.questionsToday)}
          note={t("admin.answersNote", {
            runs: t(stats.runsToday === 1 ? "admin.runsOne" : "admin.runsMany", { n: stats.runsToday }),
            questions: t(stats.questionsToday === 1 ? "admin.questionsOne" : "admin.questionsMany", { n: stats.questionsToday }),
          })}
        />
        <Tile label={t("admin.saved")} value={t("admin.ofN", { a: stats.savedReports7Days, b: stats.finishedRuns7Days })} note={t("admin.savedNote")} />
        <Tile label={t("admin.active")} value={String(stats.activeAccounts7Days)} note={t(stats.accounts === 1 ? "admin.activeNoteOne" : "admin.activeNote", { n: stats.accounts })} />
      </div>
      <figure className="mt-5 rounded-lg border p-4">
        <figcaption className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span className="font-medium">{t("admin.perDay")}</span>
          <span className="text-xs text-muted-foreground">{t("admin.perDayTotal", { cost: money(stats.cost7Days) })}</span>
        </figcaption>
        <ul className="mt-4 grid h-40 grid-cols-7 items-end gap-2 border-b" aria-label={t("admin.perDay")}>
          {stats.perDay.map((d) => (
            <li key={d.day} className="flex h-full flex-col items-center justify-end">
              <span className="mb-1 text-[10px] text-muted-foreground tabular-nums">{money(d.costUsd)}</span>
              <span className="block w-3/5 max-w-6 rounded-t bg-[#2a78d6]" style={{ height: `${Math.max((d.costUsd / max) * 85, 1)}%` }} aria-hidden="true" />
              <span className="sr-only">
                {d.day}: {money(d.costUsd)}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-1 grid grid-cols-7 gap-2 text-center text-[11px] text-muted-foreground" aria-hidden="true">
          {stats.perDay.map((d) => (
            <span key={d.day}>{weekday(d.day)}</span>
          ))}
        </div>
      </figure>
      <p className="mt-3 text-xs text-muted-foreground">{t("admin.note")}</p>
    </section>
  );
}
