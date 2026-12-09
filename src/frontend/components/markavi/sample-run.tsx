"use client";

import { useEffect, useState } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { AskRobotIcon } from "@/frontend/components/markavi/ask-robot-icon";

/** The tool calls of the sample run, shown one by one. The notes are tool output, so they stay as the tool wrote them. */
const CALLS = [
  { call: 'search_companies("AI meeting assistant, Germany")', note: "8 results" },
  { call: 'read_page("tldv.io/pricing")', note: "price quote found" },
  { call: 'check_quote("Business plan, 29 USD")', note: "found again" },
];

/** The home page's sample run. It plays the steps in order, then waits for a yes or no; "Play it again" starts over. */
export function SampleRun() {
  const [run, setRun] = useState(0);
  return <SampleRunPlayer key={run} onAgain={() => setRun((r) => r + 1)} />;
}

function SampleRunPlayer({ onAgain }: { onAgain: () => void }) {
  const t = useT();
  // Steps 0 to 3 play the run; step 4 means the run waits for the user.
  const [step, setStep] = useState(0);
  const [choice, setChoice] = useState<"yes" | "no" | null>(null);

  useEffect(() => {
    if (step >= 4) return;
    const id = setTimeout(() => setStep((s) => s + 1), 1100);
    return () => clearTimeout(id);
  }, [step]);

  const waiting = step >= 4;
  const answered = choice !== null;

  const pill = choice === "yes" ? t("home.sample.pillSaved") : choice === "no" ? t("home.sample.pillSkipped") : waiting ? t("home.sample.needs") : t("home.sample.pillSearching");
  const pillClass = waiting && !answered ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground";
  const bubble = choice === "yes" ? t("home.sample.bubbleSaved") : choice === "no" ? t("home.sample.bubbleSkipped") : waiting ? t("home.sample.message") : t("home.sample.bubblePlan");

  const tiles = [
    { label: t("home.sample.stepPlan"), value: t("home.sample.done"), ok: true },
    { label: t("home.sample.stepFind"), value: step >= 1 ? t("home.sample.found") : t("home.sample.searching"), ok: step >= 1 },
    { label: t("home.sample.stepRead"), value: step >= 2 ? t("home.sample.read") : t("home.sample.waiting"), ok: step >= 2 },
    { label: t("home.sample.stepCheck"), value: step >= 3 ? t("home.sample.done") : t("home.sample.waiting"), ok: step >= 3 },
  ];

  return (
    <div className="surface-card p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">{t("home.sample.title")}</span>
        <span aria-live="polite" className={`whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium ${pillClass}`}>
          {pill}
        </span>
      </div>

      <ol className="mt-4 grid grid-cols-2 gap-2">
        {tiles.map((tile) => (
          <li key={tile.label} className={`rounded-lg px-3 py-2 ${tile.ok ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" : "bg-muted text-muted-foreground"}`}>
            <div className="text-sm font-medium">{tile.label}</div>
            <div className="text-xs">{tile.value}</div>
          </li>
        ))}
      </ol>

      <div className="mt-4 flex items-start gap-3">
        <AskRobotIcon size={48} />
        <p className="flex-1 rounded-2xl bg-muted/60 p-3 text-sm leading-relaxed">{bubble}</p>
      </div>

      <ul className="mt-4 min-h-[7rem] space-y-1 font-mono text-xs text-muted-foreground">
        {CALLS.slice(0, step).map((c) => (
          <li key={c.call} className="flex flex-wrap justify-between gap-x-3">
            <span>{c.call}</span>
            <span>{c.note}</span>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        {answered ? (
          <button type="button" onClick={onAgain} className="rounded-full border px-4 py-1.5 text-sm font-medium hover:bg-muted">
            {t("home.sample.playAgain")}
          </button>
        ) : waiting ? (
          <>
            <span className="text-sm">{t("home.sample.ask")}</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setChoice("yes")} className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground">
                {t("home.sample.yes")}
              </button>
              <button type="button" onClick={() => setChoice("no")} className="rounded-lg border px-3 py-1.5 text-sm font-medium">
                {t("home.sample.no")}
              </button>
            </div>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">{t("home.sample.footer")}</span>
        )}
      </div>
    </div>
  );
}
