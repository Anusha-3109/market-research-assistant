"use client";

import { ArrowRight, History } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import { Cite } from "@/frontend/components/markavi/report-view";
import { Badge } from "@/frontend/components/ui/badge";
import { api, type ChangesReply } from "@/frontend/lib/client/api";
import { localeOf } from "@/backend/i18n/languages";
import type { MessageKey } from "@/backend/i18n/translate";
import type { Change, ChangeArea, ChangeType } from "@/backend/report/changes";
import type { Report } from "@/backend/report/schema";

const AREAS: ChangeArea[] = ["competitors", "prices", "marketFigures", "revenue", "relationships", "customerWins", "events"];

const BADGE: Record<ChangeType, string> = {
  added: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  changed: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  not_found: "border-border bg-muted text-muted-foreground",
};

/**
 * What changed since your last saved report on the same research, at the top
 * of the report. New values are cited in this report; earlier values link to
 * the earlier report, where their sources are. Shows nothing for a first report.
 */
export function ReportChanges({ report }: { report: Report }) {
  const { t, language } = useI18n();
  const [reply, setReply] = useState<ChangesReply | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .changes(report.runId)
      .then((r) => alive && setReply(r))
      .catch(() => undefined); // the report still shows; only the comparison is missing
    return () => {
      alive = false;
    };
  }, [report.runId]);

  if (!reply?.earlier) return null;
  // A relationship's value is its type (competitor, partner…), shown in the page's language.
  const shown = (c: Change, v: string | null) => (v && c.area === "relationships" ? t(`report.group.${v}` as MessageKey) : v);
  const date = new Date(reply.earlier.createdAt).toLocaleDateString(localeOf(language), { day: "numeric", month: "short", year: "numeric" });
  const earlierLink = (
    <Link href={`/runs/${encodeURIComponent(reply.earlier.runId)}`} className="font-medium underline underline-offset-4">
      {t("changes.earlier")}
    </Link>
  );

  if (reply.changes.length === 0) {
    return (
      <p className="mt-3 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm text-muted-foreground">
        <History className="size-4" aria-hidden="true" />
        {t("changes.none", { date })} {earlierLink}
      </p>
    );
  }

  return (
    <section aria-labelledby="changes-title" className="mt-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="changes-title" className="flex items-center gap-2 text-base font-semibold">
          <History className="size-4" aria-hidden="true" />
          {t("changes.title", { date })}
        </h2>
        <span className="text-sm">{earlierLink}</span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{t("changes.note")}</p>
      <div className="mt-3 space-y-3">
        {AREAS.map((area) => {
          const list = reply.changes.filter((c) => c.area === area);
          if (!list.length) return null;
          return (
            <div key={area}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t(`changes.area.${area}` as MessageKey)}</h3>
              <ul className="mt-1 space-y-1.5 text-sm">
                {list.map((c, i) => (
                  <li key={`${c.label}-${i}`} className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className={`text-[10px] ${BADGE[c.type]}`}>
                      {t(`changes.type.${c.type}` as MessageKey)}
                    </Badge>
                    <span className={c.type === "not_found" ? "text-muted-foreground" : "font-medium"}>{c.label}</span>
                    {c.type === "changed" ? (
                      <span className="inline-flex items-center gap-1">
                        <span className="text-muted-foreground line-through">{shown(c, c.before)}</span>
                        <ArrowRight className="size-3.5" aria-label={t("changes.to")} />
                        <span>{shown(c, c.after)}</span>
                      </span>
                    ) : c.type === "added" && c.after ? (
                      <span>{shown(c, c.after)}</span>
                    ) : c.type === "not_found" && c.before ? (
                      <span className="text-muted-foreground">({t("changes.was", { value: shown(c, c.before) ?? "" })})</span>
                    ) : null}
                    {c.fact && <Cite fact={c.fact} report={report} />}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
