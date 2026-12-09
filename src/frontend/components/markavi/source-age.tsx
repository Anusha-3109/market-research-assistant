"use client";

import { CalendarClock } from "lucide-react";
import { useT } from "@/frontend/components/i18n-provider";
import { ageSummary, factAges, OLD_AFTER_YEARS, type FactAge } from "@/backend/report/age";
import type { Fact, Report } from "@/backend/report/schema";

/** Fact ages per report and day, so the many citations of one report share one pass. */
const cache = new WeakMap<Report, { day: string; ages: Map<string, FactAge> }>();

function agesOf(report: Report): Map<string, FactAge> {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const hit = cache.get(report);
  if (hit && hit.day === day) return hit.ages;
  const ages = factAges(report, now);
  cache.set(report, { day, ages });
  return ages;
}

/** A small amber badge after a fact whose best date is more than two years old. */
export function OldBadge({ fact, report }: { fact: Fact; report: Report }) {
  const t = useT();
  const age = agesOf(report).get(fact.id);
  if (!age?.old || !age.date) return null;
  return (
    <span
      title={t("age.badgeHint", { years: OLD_AFTER_YEARS })}
      className="ml-1 inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1 align-middle text-[10px] leading-4 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
    >
      {t("age.from", { year: age.date.slice(0, 4) })}
    </span>
  );
}

/** One line on how much of the report rests on pages or figures more than two years old, and how much has no date. */
export function AgeNotice({ report, className = "" }: { report: Report; className?: string }) {
  const t = useT();
  const s = ageSummary(report, new Date());
  if (s.total === 0) return null;
  const undated = s.undated > 0 ? ` ${t("age.undated", { n: s.undated })}` : "";
  return s.old > 0 ? (
    <p role="note" className={`flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200 ${className}`}>
      <CalendarClock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        {t("age.old", { n: s.old, total: s.total, years: OLD_AFTER_YEARS })}
        {undated}
      </span>
    </p>
  ) : (
    <p role="note" className={`flex items-start gap-2 text-xs text-muted-foreground ${className}`}>
      <CalendarClock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>
        {t("age.noneOld", { total: s.total, years: OLD_AFTER_YEARS })}
        {undated}
      </span>
    </p>
  );
}
