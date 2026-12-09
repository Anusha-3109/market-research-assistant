"use client";

import { Minus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import { AskPanel } from "@/frontend/components/markavi/ask-panel";
import { AskRobotIcon } from "@/frontend/components/markavi/ask-robot-icon";
import { Button } from "@/frontend/components/ui/button";
import type { RunSummary } from "@/backend/agent/runner";
import { api } from "@/frontend/lib/client/api";
import { askableReports, pickReport } from "@/frontend/lib/client/ask-reports";
import { localeOf } from "@/backend/i18n/languages";
import { cn } from "@/frontend/lib/utils";

/**
 * Ask about a report from anywhere on the page: a round robot button at the
 * bottom right opens the Ask chat as a small card in that corner (on phones a
 * card with a margin all round, never the full screen). On a report's page it
 * asks about that report; elsewhere (the home page) it first offers your saved
 * reports, newest first. Minimising keeps the chat as it was, typed question
 * included; Esc inside the card or the minimise button collapses it and gives
 * the focus back to the robot. A spacer keeps the page's last lines clear of
 * the button.
 */
export function AskChatLauncher({ runId }: { runId?: string }) {
  const { t, language } = useI18n();
  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState(false);
  const [reports, setReports] = useState<RunSummary[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  // Focus the question box once per opening, not each time the chosen report changes.
  const focusPending = useRef(false);
  const current = runId ?? chosen;

  useEffect(() => {
    if (!open || runId) return;
    let alive = true;
    api
      .listRuns()
      .then((runs) => {
        if (!alive) return;
        const offered = askableReports(runs);
        setReports(offered);
        setChosen((c) => pickReport(offered, c));
      })
      .catch(() => alive && setLoadFailed(true));
    return () => {
      alive = false;
    };
  }, [open, runId]);

  useEffect(() => {
    if (!open || !focusPending.current) return;
    const input = panel.current?.querySelector<HTMLInputElement>("form input");
    if (!input) return;
    input.focus();
    focusPending.current = false;
  }, [open, current]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (!panel.current?.contains(document.activeElement)) return;
      setOpen(false);
      requestAnimationFrame(() => launcher.current?.focus());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function openChat() {
    focusPending.current = true;
    setLoadFailed(false);
    setStarted(true);
    setOpen(true);
  }

  function minimise() {
    setOpen(false);
    requestAnimationFrame(() => launcher.current?.focus());
  }

  const title = runId ? t("ask.title") : t("ask.titleAny");

  return (
    <>
      <div aria-hidden="true" className="h-20" />
      {!open && (
        <button
          ref={launcher}
          type="button"
          onClick={openChat}
          aria-label={title}
          title={title}
          aria-expanded={false}
          className="fixed right-4 bottom-4 z-40 rounded-full shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:right-6 sm:bottom-6"
        >
          <AskRobotIcon size={60} />
        </button>
      )}
      {started && (
        <div
          ref={panel}
          role="dialog"
          aria-label={title}
          className={cn(
            "fixed right-4 bottom-4 z-50 h-[min(28rem,calc(100dvh-6rem))] w-[calc(100vw-2rem)] max-w-[24rem] flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl sm:right-6 sm:bottom-6",
            open ? "flex" : "hidden",
          )}
        >
          <div className="flex items-start gap-2 border-b px-4 py-3">
            <AskRobotIcon size={32} />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold">{title}</h2>
              <p className="text-xs text-muted-foreground">{t("ask.subtitle")}</p>
            </div>
            <Button type="button" variant="outline" size="icon-sm" onClick={minimise} aria-label={t("ask.close")}>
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
          {!runId && loadFailed && (
            <p role="alert" className="px-3 py-4 text-sm text-destructive">
              {t("ask.reportsFailed")}
            </p>
          )}
          {!runId && !loadFailed && reports === null && <p className="px-3 py-4 text-sm text-muted-foreground">{t("runs.loading")}</p>}
          {!runId && !loadFailed && reports?.length === 0 && <p className="px-3 py-4 text-sm text-muted-foreground">{t("ask.noReports")}</p>}
          {current && <AskPanel key={current} runId={current} className="min-h-0 flex-1 rounded-none border-0 shadow-none" />}
        </div>
      )}
    </>
  );
}
