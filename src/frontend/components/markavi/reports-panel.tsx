"use client";

import { ChevronDown, RotateCw } from "lucide-react";
import { useState } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { PullToRefresh } from "@/frontend/components/markavi/pull-to-refresh";
import { RunsList, useRuns } from "@/frontend/components/markavi/runs-list";

/**
 * Your reports: always shown on wide screens; behind a button on a phone, so the page itself comes first.
 * Pull the list down on a touch screen, or press the refresh button, to load it again.
 */
export function ReportsPanel({ currentId }: { currentId?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { runs, refreshing, refresh, fresh } = useRuns();
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex flex-1 items-center justify-between text-xs font-medium uppercase tracking-wide text-muted-foreground md:pointer-events-none"
        >
          {t("runs.yours")}
          <ChevronDown className={`size-4 transition-transform md:hidden ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => void refresh()}
          aria-label={t("runs.refresh")}
          title={t("runs.refresh")}
          aria-busy={refreshing}
          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RotateCw className={`size-3.5 ${refreshing ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
        </button>
      </div>
      <p role="status" className="sr-only">
        {refreshing ? t("runs.refreshing") : ""}
      </p>
      <div className={open ? "block" : "hidden md:block"}>
        <PullToRefresh onRefresh={refresh} refreshing={refreshing}>
          <RunsList runs={runs} currentId={currentId} fresh={fresh} />
        </PullToRefresh>
      </div>
    </div>
  );
}
