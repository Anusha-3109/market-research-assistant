"use client";

import { Minus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/components/i18n-provider";
import { AskPanel } from "@/components/markavi/ask-panel";
import { AskRobotIcon } from "@/components/markavi/ask-robot-icon";
import { Button } from "@/components/ui/button";
import type { RunSummary } from "@/lib/agent/runner";
import { api } from "@/lib/client/api";
import { askableReports } from "@/lib/client/ask-reports";
import { localeOf } from "@/lib/i18n/languages";

/**
 * Ask about a report from anywhere on the page: a round button at the bottom
 * right opens the same Ask chat in a panel on the right (full width on phones).
 * On a report's page it asks about that report; elsewhere (the home page) it
 * first offers your saved reports, newest first. Esc or the close button shuts
 * it and gives the focus back to the button.
 */
export function AskChatLauncher({ runId }: { runId?: string }) {
  const { t, language } = useI18n();
  const [open, setOpen] = useState(false);
  const [reports, setReports] = useState<RunSummary[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const current = runId ?? chosen;

  useEffect(() => {
    if (!open || runId) return;
    let alive = true;
    api
      .listRuns()
      .then((runs) => {
        if (!alive) return;
        const list = askableReports(runs);
        setReports(list);
        setChosen((c) => (c && list.some((r) => r.runId === c) ? c : (list[0]?.runId ?? null)));
      })
      .catch(() => alive && setReports([]));
    return () => {
      alive = false;
    };
  }, [open, runId]);

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLInputElement>("form input")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      requestAnimationFrame(() => launcher.current?.focus());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, current]);

  function close() {
    setOpen(false);
    requestAnimationFrame(() => launcher.current?.focus());
  }

  const title = runId ? t("ask.title") : t("ask.titleAny");

  return (
    <>
      {!open && (
        <button
          ref={launcher}
          type="button"
          onClick={() => setOpen(true)}
          aria-label={title}
          title={title}
          aria-expanded={false}
          className="fixed right-4 bottom-4 z-40 rounded-full shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:right-6 sm:bottom-6"
        >
          <AskRobotIcon size={60} />
        </button>
      )}
      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-label={title}
          className="fixed right-4 bottom-4 z-50 flex h-[min(28rem,calc(100dvh-6rem))] w-[calc(100vw-2rem)] max-w-[24rem] flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl sm:right-6 sm:bottom-6"
        >
          <div className="flex items-start gap-2 border-b px-4 py-3">
            <AskRobotIcon size={32} />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold">{title}</h2>
              <p className="text-xs text-muted-foreground">{t("ask.subtitle")}</p>
            </div>
            <Button type="button" variant="outline" size="icon-sm" onClick={close} aria-label={t("ask.close")}>
              <Minus className="size-4" />
            </Button>
          </div>
          {!runId && reports && reports.length > 0 && (
            <label className="flex flex-col gap-1 border-b px-3 py-2 text-xs text-muted-foreground">
              {t("ask.pickReport")}
              <select
                value={chosen ?? ""}
                onChange={(e) => setChosen(e.target.value)}
                className="h-9 w-full rounded-md border bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {reports.map((r) => (
                  <option key={r.runId} value={r.runId}>
                    {r.title} · {new Date(r.createdAt).toLocaleDateString(localeOf(language))}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!runId && reports === null && <p className="px-3 py-4 text-sm text-muted-foreground">{t("runs.loading")}</p>}
          {!runId && reports?.length === 0 && <p className="px-3 py-4 text-sm text-muted-foreground">{t("ask.noReports")}</p>}
          {current && <AskPanel key={current} runId={current} className="min-h-0 flex-1 rounded-none border-0 shadow-none" />}
        </div>
      )}
    </>
  );
}
