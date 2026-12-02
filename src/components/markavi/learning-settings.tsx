"use client";

import { useState } from "react";
import { useT } from "@/components/i18n-provider";
import { api, ApiError } from "@/lib/client/api";
import type { FeedbackStats } from "@/lib/feedback";
import { cn } from "@/lib/utils";

const share = (s: { ratings: number; up: number }) => (s.ratings ? `${Math.round((s.up / s.ratings) * 100)}%` : "—");

/**
 * Settings, Admin (the owner only): whether Ask learns from ratings, for every account,
 * and how answers written with and without lessons were rated (last 7 days).
 */
export function LearningSettings({ initial, stats }: { initial: boolean; stats: FeedbackStats["learning"] }) {
  const t = useT();
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const r = await api.saveSettings({ learnFromRatings: !on });
      setOn(r.learnFromRatings ?? !on);
      setSaved(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-medium">{t("learn.title")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("learn.intro")}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={t("learn.title")}
          disabled={busy}
          onClick={toggle}
          className={cn(
            "relative mt-1 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:opacity-60",
            on ? "border-primary bg-primary" : "bg-muted",
          )}
        >
          <span className={cn("inline-block size-3.5 rounded-full bg-background shadow transition-transform", on ? "translate-x-4" : "translate-x-0.5")} />
        </button>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {(
          [
            ["learn.with", stats.withLessons],
            ["learn.without", stats.without],
          ] as const
        ).map(([label, s]) => (
          <div key={label} className="rounded-lg bg-muted/60 p-3">
            <p className="text-xs text-muted-foreground">{t(label)}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{share(s)}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{s.ratings ? t("fb.helpfulNote", { up: s.up, n: s.ratings }) : t("fb.none")}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{t("learn.note")}</p>
      {saved && (
        <p role="status" className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">
          {t(on ? "learn.savedOn" : "learn.savedOff")}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
