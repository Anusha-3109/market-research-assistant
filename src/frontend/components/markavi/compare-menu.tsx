"use client";

import { ChevronDown, Columns2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import type { RunSummary } from "@/backend/agent/runner";
import { api } from "@/frontend/lib/client/api";
import { localeOf } from "@/backend/i18n/languages";
import type { ReportMode } from "@/backend/report/schema";

/** Pick another of your saved reports of the same kind to see side by side with this one. */
export function CompareMenu({ runId, mode }: { runId: string; mode: ReportMode }) {
  const { t, language } = useI18n();
  const menu = useRef<HTMLDetailsElement>(null);
  const [runs, setRuns] = useState<RunSummary[] | null>(null);

  // Close on a click outside or Escape, like the Download menu.
  useEffect(() => {
    const close = (e: Event) => {
      const el = menu.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  /** Loads your saved reports the first time the menu opens. */
  function opened() {
    if (menu.current?.open && runs === null) {
      api
        .listRuns()
        .then((all) => setRuns(all.filter((r) => r.saved && r.mode === mode && r.runId !== runId)))
        .catch(() => setRuns([]));
    }
  }

  const date = (at: string) => new Date(at).toLocaleDateString(localeOf(language), { day: "numeric", month: "short" });

  return (
    <details ref={menu} className="relative" onToggle={opened}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md border bg-card px-3 py-1.5 text-sm hover:bg-muted [&::-webkit-details-marker]:hidden">
        <Columns2 className="size-3.5" aria-hidden="true" /> {t("compare.button")} <ChevronDown className="size-3.5" aria-hidden="true" />
      </summary>
      <div className="absolute right-0 z-20 mt-1 w-72 overflow-hidden rounded-md border bg-popover text-sm shadow-md">
        <p className="border-b px-3 py-2 text-xs text-muted-foreground">{t("compare.pick")}</p>
        {runs === null ? (
          <p className="flex items-center gap-2 px-3 py-2 text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {t("common.loading")}
          </p>
        ) : runs.length === 0 ? (
          <p className="px-3 py-2 text-muted-foreground">{t("compare.noneToPick")}</p>
        ) : (
          <ul className="max-h-72 overflow-y-auto">
            {runs.map((r) => (
              <li key={r.runId} className="border-t first:border-t-0">
                <Link href={`/compare?a=${encodeURIComponent(runId)}&b=${encodeURIComponent(r.runId)}`} className="flex items-baseline justify-between gap-2 px-3 py-2 hover:bg-muted">
                  <span className="truncate">{r.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{date(r.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
