"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { RunSummary } from "@/lib/agent/runner";
import { api } from "@/lib/client/api";
import { useI18n } from "@/components/i18n-provider";
import { StatusBadge } from "@/components/markavi/status-badge";
import { localeOf } from "@/lib/i18n/languages";

/** Your saved and in-progress runs. */
export function RunsList({ currentId }: { currentId?: string }) {
  const { t, language } = useI18n();
  const [runs, setRuns] = useState<RunSummary[] | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => api.listRuns().then((r) => alive && setRuns(r)).catch(() => alive && setRuns([]));
    load();
    const timer = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (runs === null) return <p className="text-sm text-muted-foreground">{t("runs.loading")}</p>;
  if (runs.length === 0) return <p className="text-sm text-muted-foreground">{t("runs.empty")}</p>;
  return (
    <ul className="space-y-1">
      {runs.slice(0, 30).map((run) => (
        <li key={run.runId}>
          <Link
            href={`/runs/${run.runId}`}
            className={`block rounded-md px-2 py-1.5 text-sm hover:bg-muted ${run.runId === currentId ? "bg-muted" : ""}`}
          >
            <span className="line-clamp-1">{run.title}</span>
            <span className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
              <StatusBadge status={run.status} saved={run.saved} />
              {new Date(run.createdAt).toLocaleDateString(localeOf(language))}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
