"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RunSummary } from "@/backend/agent/runner";
import { api } from "@/frontend/lib/client/api";
import { MIN_REFRESH_MS, newIds } from "@/frontend/lib/client/pull";
import { useI18n } from "@/frontend/components/i18n-provider";
import { StatusBadge } from "@/frontend/components/markavi/status-badge";
import { localeOf } from "@/backend/i18n/languages";

/**
 * Your saved and in-progress runs: loaded once, checked again every 5 seconds,
 * and on demand with refresh (pull to refresh or the refresh button). After a
 * refresh, the runs that were not there before are marked as new.
 */
export function useRuns() {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [fresh, setFresh] = useState<string[]>([]);
  const runsRef = useRef<RunSummary[] | null>(null);
  const busy = useRef(false);

  const show = useCallback((list: RunSummary[]) => {
    runsRef.current = list;
    setRuns(list);
  }, []);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .listRuns()
        .then((r) => alive && !busy.current && show(r))
        .catch(() => alive && runsRef.current === null && show([]));
    load();
    const timer = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [show]);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    const before = (runsRef.current ?? []).map((r) => r.runId);
    try {
      // The ring turns at least a moment, so a quick answer still reads as a refresh.
      const [list] = await Promise.all([api.listRuns(), new Promise((r) => setTimeout(r, MIN_REFRESH_MS))]);
      setFresh(newIds(before, list.map((r) => r.runId)));
      show(list);
    } catch {
      // Keep the list as it was; the next automatic check tries again.
    } finally {
      busy.current = false;
      setRefreshing(false);
    }
  }, [show]);

  return { runs, refreshing, refresh, fresh };
}

/** The list itself; new runs after a refresh fade in on top. */
export function RunsList({ runs, currentId, fresh = [] }: { runs: RunSummary[] | null; currentId?: string; fresh?: string[] }) {
  const { t, language } = useI18n();

  if (runs === null) return <p className="text-sm text-muted-foreground">{t("runs.loading")}</p>;
  if (runs.length === 0) return <p className="text-sm text-muted-foreground">{t("runs.empty")}</p>;
  return (
    <ul className="space-y-1">
      {runs.slice(0, 30).map((run) => (
        <li key={run.runId} className={fresh.includes(run.runId) ? "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-500" : undefined}>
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
