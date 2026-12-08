import { existsSync } from "node:fs";
import path from "node:path";
import { Compass } from "lucide-react";
import Link from "next/link";
import { PreviewFrame } from "./preview-frame";

/** Local preview only: the Markavi demo video, shown when public/markavi-demo.mp4 exists. */
const DEMO_VIDEO = "/markavi-demo.mp4";
const hasDemoVideo = existsSync(path.join(process.cwd(), "public", "markavi-demo.mp4"));

/**
 * Local preview only: the start page. Flow and Benchmarks open their own pages
 * (/start-preview/flow and /start-preview/benchmarks). Sample text, not linked from the app.
 */
const HOW = [
  "Input check. A product, country or company that is not a name, or reads like instructions, is turned back before any model sees it.",
  "Workflow. Code runs the steps of the chosen mode in a fixed order; the model does one small job at a time.",
  "Tools. Each tool tries its main source first, then the backups; what cannot be found is reported as not found.",
  "Your review. The run pauses so you can keep, remove, relabel or add companies.",
  "Final check. Code checks every quote, number and name, repairs what it can, removes the rest, and lists every change.",
  "Report. After your approval: numbered sources, Ask about the report, and Markdown, PDF or slides.",
];

const NEVER = ["Invents a quote", "Guesses a customer name", "Lists a company it cannot find", "Answers past the report"];

const STACK = ["Next.js 16", "LangGraph", "SQLite (libsql)", "Claude and OpenRouter models", "Firecrawl and Tavily", "Google Cloud Run", "Brevo email"];

const REPO = "https://github.com/Anusha-3109/market-research-assistant/tree/nextjs-rebuild";

export default function StartPreview() {
  return (
    <PreviewFrame>
      <div className="space-y-12 pb-12 pt-4">
        <section className="grid items-start gap-8 md:grid-cols-2">
          <div className="pt-2">
            <h1 className="text-3xl font-semibold leading-tight tracking-tight">Market research with a source for every claim</h1>
            <p className="mt-4 leading-relaxed text-muted-foreground">
              Markavi reads the company&apos;s own pages and filings, checks every quote, and asks you before it adds anything to your report.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <span className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Start a research</span>
              <span className="rounded-lg border px-4 py-2 text-sm font-medium">See the results</span>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">The demo is a sample run, shortened. Nothing here is saved.</p>
          </div>

          <div className="surface-card p-5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-muted-foreground">Sample run: AI meeting assistant, Germany</span>
              <span className="whitespace-nowrap rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900 dark:bg-amber-900 dark:text-amber-100">
                Needs your yes
              </span>
            </div>
            <ol className="mt-4 grid grid-cols-2 gap-2">
              <li className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"><div className="text-sm font-medium">Plan</div><div className="text-xs">done</div></li>
              <li className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"><div className="text-sm font-medium">Find companies</div><div className="text-xs">8 found</div></li>
              <li className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-950 dark:text-amber-200"><div className="text-sm font-medium">Read sources</div><div className="text-xs">3 of 5 read</div></li>
              <li className="rounded-lg bg-muted px-3 py-2 text-muted-foreground"><div className="text-sm font-medium">Check quotes</div><div className="text-xs">waiting</div></li>
            </ol>
            <p className="mt-4 rounded-xl bg-muted/60 p-3 text-sm leading-relaxed">
              tl;dv has a German page with prices, so I want to add it to the report. Nothing is saved until you say yes.
            </p>
            <ul className="mt-4 space-y-1 font-mono text-xs text-muted-foreground">
              <li className="flex flex-wrap justify-between gap-x-3"><span>search_companies(&quot;AI meeting assistant, Germany&quot;)</span><span>8 results</span></li>
              <li className="flex flex-wrap justify-between gap-x-3"><span>read_page(&quot;tldv.io/pricing&quot;)</span><span>price quote found</span></li>
              <li className="flex flex-wrap justify-between gap-x-3"><span>check_quote(&quot;Business plan, 29 USD&quot;)</span><span>found again</span></li>
            </ul>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
              <span className="text-sm">Plan: add tl;dv to the report</span>
              <div className="flex gap-2">
                <span className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground">Yes, add it</span>
                <span className="rounded-lg border px-3 py-1.5 text-sm font-medium">Not now</span>
              </div>
            </div>
          </div>
        </section>

        <section id="how" className="scroll-mt-6">
          <h2 className="text-xl font-medium">How it works</h2>
          <p className="mt-1 text-sm text-muted-foreground">The same six parts for every research, from your question to the report.</p>
          <ol className="mt-4 grid gap-3 sm:grid-cols-2">
            {HOW.map((line) => {
              const [title, ...rest] = line.split(". ");
              return (
                <li key={title} className="surface-card p-4 text-sm leading-relaxed">
                  <span className="font-medium">{title}.</span> <span className="text-muted-foreground">{rest.join(". ")}</span>
                </li>
              );
            })}
          </ol>
        </section>

        <section id="safety" className="scroll-mt-6">
          <div className="surface-card p-5">
            <h2 className="text-xl font-medium">Safety: what Markavi never does</h2>
            <ul className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              {NEVER.map((n) => (
                <li key={n} className="flex items-center gap-2">
                  <span className="size-2 rounded-full bg-emerald-500" aria-hidden="true" />
                  {n}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-label="Markavi demo video" className="surface-card p-3">
          {hasDemoVideo ? (
            <video controls preload="metadata" className="w-full rounded-xl" src={DEMO_VIDEO}>
              Your browser cannot play the demo video.
            </video>
          ) : (
            <div className="flex aspect-video items-center justify-center rounded-xl bg-muted/50 text-sm text-muted-foreground">
              Markavi demo video goes here (public/markavi-demo.mp4)
            </div>
          )}
        </section>

        <footer className="border-t pt-10">
          <h2 className="text-2xl font-semibold tracking-tight">Built with</h2>
          <ul className="mt-5 flex flex-wrap gap-2">
            {STACK.map((s) => (
              <li key={s} className="rounded-full border bg-card px-4 py-1.5 text-sm">
                {s}
              </li>
            ))}
          </ul>
          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t pt-6 text-sm text-muted-foreground">
            <div className="flex items-center gap-2">
              <Compass className="size-5" aria-hidden="true" />
              <span>Markavi: market research with a source for every claim.</span>
            </div>
            <nav aria-label="Footer" className="flex flex-wrap gap-5">
              <a href={REPO} className="hover:text-foreground">
                GitHub
              </a>
              <a href={`${REPO}/docs/architecture.md`} className="hover:text-foreground">
                Architecture
              </a>
              <Link href="/help" className="hover:text-foreground">
                Help
              </Link>
              <Link href="/settings" className="hover:text-foreground">
                Settings
              </Link>
              <Link href="/help" className="hover:text-foreground">
                Privacy
              </Link>
            </nav>
          </div>
        </footer>
      </div>
    </PreviewFrame>
  );
}
