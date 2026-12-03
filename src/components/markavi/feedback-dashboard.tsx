"use client";

import { useI18n } from "@/components/i18n-provider";
import { modelLabel } from "@/lib/agent/models";
import type { FeedbackStats } from "@/lib/feedback";
import type { MessageKey } from "@/lib/i18n/translate";
import { localeOf } from "@/lib/i18n/languages";

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-lg bg-muted/60 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

/** Settings, Admin (the owner only): how answers and reports were rated in the last 7 days. */
export function FeedbackDashboard({ stats }: { stats: FeedbackStats }) {
  const { t, language } = useI18n();
  const date = (at: string) => new Date(at).toLocaleDateString(localeOf(language), { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <h2 className="font-medium">{t("fb.title")}</h2>
      <p className="mt-1 mb-4 text-sm text-muted-foreground">{t("fb.intro")}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile
          label={t("fb.helpful")}
          value={stats.ratings ? `${Math.round((stats.up / stats.ratings) * 100)}%` : "—"}
          note={stats.ratings ? t("fb.helpfulNote", { up: stats.up, n: stats.ratings }) : t("fb.none")}
        />
        <Tile
          label={t("fb.rated")}
          value={t("admin.ofN", { a: stats.ratings, b: Math.max(stats.rateable, stats.ratings) })}
          note={t("fb.ratedNote", { answers: stats.answersRated, reports: stats.reportsRated })}
        />
        <Tile
          label={t("fb.topReason")}
          value={stats.topReason ? t(`rating.reason.${stats.topReason.reason}` as MessageKey) : "—"}
          note={stats.topReason ? t("fb.topReasonNote", { n: stats.topReason.count, downs: stats.topReason.downs }) : t("fb.noDowns")}
        />
      </div>
      <h3 className="mt-5 text-sm font-medium">{t("fb.comments")}</h3>
      {stats.comments.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">{t("fb.noComments")}</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {stats.comments.map((c, i) => (
            <li key={i} className="rounded-lg border px-3 py-2 text-sm">
              {/* Typed by a user: shown as plain text. */}
              <p className="whitespace-pre-line break-words">“{c.comment}”</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {[date(c.at), c.subject, c.model && modelLabel(c.model), c.tone && t(`style.tone.${c.tone}` as MessageKey), c.length && t(`style.length.${c.length}` as MessageKey)]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
