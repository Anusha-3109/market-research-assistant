import { existsSync } from "node:fs";
import path from "node:path";
import { Suspense } from "react";
import { AppShell } from "@/components/markavi/app-shell";
import { AskRobotIcon } from "@/components/markavi/ask-robot-icon";
import { AskChatLauncher } from "@/components/markavi/ask-chat-launcher";
import { SampleRun } from "@/components/markavi/sample-run";
import { StartForm } from "@/components/markavi/start-form";
import { loadEvaluationPage } from "@/lib/eval/results-page";
import { localeOf } from "@/lib/i18n/languages";
import { requestLanguage } from "@/lib/i18n/server";
import { translator } from "@/lib/i18n/translate";

/** Shown when public/markavi-demo.mp4 exists; the video is added by the owner. */
const DEMO_VIDEO = "/markavi-demo.mp4";
const hasDemoVideo = existsSync(path.join(process.cwd(), "public", "markavi-demo.mp4"));

/** Product and tool names stay as they are in every language. */
const STACK = ["Next.js 16", "LangGraph", "SQLite (libsql)", "Claude and OpenRouter models", "Firecrawl and Tavily", "Google Cloud Run", "Brevo email"];

/** A share from 0 to 1, shown as a whole percentage; "–" when the round has no such figure. */
function pctOf(share: number | null): string {
  return share === null ? "–" : `${Math.round(share * 100)}%`;
}

/** "final-2026-12-04" → "4 Dec 2026" in the reader's language; any other name is shown as it is. */
function roundDate(name: string, locale: string): string {
  const m = name.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return name;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** A step or check written as "Title. Text": the title is shown in bold. */
function Titled({ text }: { text: string }) {
  const [title, ...rest] = text.split(". ");
  return (
    <>
      <span className="font-medium">{title}.</span> <span className="text-muted-foreground">{rest.join(". ")}</span>
    </>
  );
}

export default async function Home() {
  const language = await requestLanguage();
  const t = translator(language);
  const final = loadEvaluationPage()?.final ?? null;
  const flow = ["home.flow.1", "home.flow.2", "home.flow.3", "home.flow.4", "home.flow.5"] as const;
  const covers = ["home.covers.1", "home.covers.2", "home.covers.3", "home.covers.4", "home.covers.5", "home.covers.6"] as const;
  const tools = ["home.tools.1", "home.tools.2", "home.tools.3"] as const;
  const checks = ["how.n1", "how.n2", "how.n3", "how.n4", "how.n5", "how.n6"] as const;
  const limits = ["home.limits.1", "home.limits.2", "home.limits.3"] as const;
  const never = ["home.safety.1", "home.safety.2", "home.safety.3", "home.safety.4"] as const;
  const notYet = ["home.notYet.1", "home.notYet.2", "home.notYet.3", "home.notYet.4"] as const;

  return (
    <AppShell layout="toggle">
      <div className="space-y-12 pb-12">
        <section className="grid items-start gap-8 md:grid-cols-2">
          <div className="pt-2">
            <h1 className="text-3xl font-semibold leading-tight tracking-tight">{t("home.h1")}</h1>
            <p className="mt-4 leading-relaxed text-muted-foreground">{t("home.lead")}</p>
            <div className="mt-6">
              {/* The form reads ?example= from the address, which is only known at request time. */}
              <Suspense fallback={<div className="h-64 w-full max-w-xl" />}>
                <StartForm />
              </Suspense>
            </div>
          </div>

          <SampleRun />
        </section>

        <section id="how" className="scroll-mt-6 space-y-10">
          <div>
            <h2 className="text-xl font-medium">{t("nav.howItWorks")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("home.how.intro")}</p>
            <ol className="mt-4 grid gap-3 md:grid-cols-5">
              {flow.map((key, i) => (
                <li key={key} className="surface-card p-4 text-sm leading-relaxed">
                  <div className="mb-2 flex items-center gap-2">
                    <AskRobotIcon size={56} animated />
                    <span className="flex size-7 items-center justify-center rounded-full bg-muted text-xs font-semibold">{i + 1}</span>
                  </div>
                  <Titled text={t(key)} />
                </li>
              ))}
            </ol>
          </div>

          <div className="grid gap-8 md:grid-cols-2">
            <div>
              <h3 className="text-xl font-medium">{t("home.covers.title")}</h3>
              <ul className="mt-4 space-y-2 text-sm leading-relaxed">
                {covers.map((key) => (
                  <li key={key} className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-foreground" aria-hidden="true" />
                    <span>{t(key)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-xl font-medium">{t("home.tools.title")}</h3>
              <ul className="mt-4 space-y-2 text-sm leading-relaxed">
                {tools.map((key) => (
                  <li key={key} className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-foreground" aria-hidden="true" />
                    <span>{t(key)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div>
            <h3 className="text-xl font-medium">{t("home.checks.title")}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{t("home.checks.intro")}</p>
            <ol className="mt-4 grid gap-3 sm:grid-cols-2">
              {checks.map((key) => (
                <li key={key} className="surface-card p-4 text-sm leading-relaxed">
                  <Titled text={t(key)} />
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="measured" className="surface-card scroll-mt-6 p-5">
          <h2 className="text-xl font-medium">{t("bench.measured")}</h2>
          {final ? (
            <>
              <p className="mt-1 text-sm text-muted-foreground">{t("bench.round", { date: roundDate(final.name, localeOf(language)) })}</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { value: final.totals.ask, label: t("bench.askRight") },
                  { value: pctOf(final.totals.recall), label: t("bench.recall") },
                  { value: final.totals.quotes, label: t("bench.quotes") },
                  { value: String(final.totals.wrongCompanies), label: t("bench.wrong") },
                ].map((c) => (
                  <div key={c.label} className="surface-card p-4">
                    <div className="text-3xl font-semibold tabular-nums">{c.value}</div>
                    <div className="mt-1 text-sm text-muted-foreground">{c.label}</div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">{t("bench.none")}</p>
          )}
        </section>

        <section id="limits" className="scroll-mt-6">
          <div className="surface-card p-5">
            <h2 className="text-xl font-medium">{t("home.limits.title")}</h2>
            <ul className="mt-4 space-y-2 text-sm leading-relaxed">
              {limits.map((key) => (
                <li key={key} className="flex gap-2">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                  <span>{t(key)}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="safety" className="scroll-mt-6">
          <div className="surface-card p-5">
            <h2 className="text-xl font-medium">{t("home.safety.title")}</h2>
            <ul className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              {never.map((key) => (
                <li key={key} className="flex items-center gap-2">
                  <span className="size-2 rounded-full bg-emerald-500" aria-hidden="true" />
                  {t(key)}
                </li>
              ))}
            </ul>
            <h3 className="mt-6 font-medium">{t("home.notYet.title")}</h3>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed">
              {notYet.map((key) => (
                <li key={key} className="flex gap-2">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                  <span>{t(key)}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-label={t("home.demo.label")} className="surface-card p-3">
          {hasDemoVideo ? (
            <video controls preload="metadata" className="w-full rounded-xl" src={DEMO_VIDEO}>
              {t("home.demo.unsupported")}
            </video>
          ) : (
            <div className="flex aspect-video items-center justify-center rounded-xl bg-muted/50 text-sm text-muted-foreground">
              {t("home.demo.placeholder")}
            </div>
          )}
        </section>

        <section className="border-t pt-10">
          <h2 className="text-2xl font-semibold tracking-tight">{t("home.built.title")}</h2>
          <ul className="mt-5 flex flex-wrap gap-2">
            {STACK.map((s) => (
              <li key={s} className="rounded-full border bg-card px-4 py-1.5 text-sm">
                {s}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <AskChatLauncher />
    </AppShell>
  );
}
