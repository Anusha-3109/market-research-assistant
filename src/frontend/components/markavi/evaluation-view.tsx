import { Check, ChevronDown, X } from "lucide-react";
import { ChartTableToggle } from "@/frontend/components/markavi/chart-table-toggle";
import { SpotlightCard, SpotlightGrid } from "@/frontend/components/markavi/spotlight-grid";
import type { CaseRun } from "@/backend/eval/run";
import { compareModels, compareRounds, costRange, type EvaluationPage, type JudgeStat, type Round } from "@/backend/eval/results-page";
import { localeOf, type Language } from "@/backend/i18n/languages";
import type { MessageKey, Translate } from "@/backend/i18n/translate";

/** The Evaluation page: read-only, from the saved result files. Nothing here runs an evaluation. */

const frac = (n: number, d: number) => (d ? `${n}/${d}` : "–");
/** The measure names the results code gives (results-page.ts), shown in the page's language. */
const MEASURE: Record<string, MessageKey> = {
  "Companies found": "eval.m.companies",
  "Ask answered right": "eval.m.ask",
  "Quotes found again": "eval.m.quotes",
  "Numbers in their quote": "eval.m.numbers",
  "Revenue right": "eval.m.revenue",
  "Relationship labels right": "eval.m.labels",
  "Prices right": "eval.m.prices",
  "Wrong companies included": "eval.m.wrong",
  "Customer names guessed": "eval.m.guessed",
  "Runs that failed": "eval.m.failed",
  "Model cost per run": "eval.m.cost",
  "Time per run": "eval.m.time",
};
const measure = (tr: Translate, label: string) => (MEASURE[label] ? tr(MEASURE[label]) : label);
const RELEVANCE: Record<string, MessageKey> = { relevant: "eval.rel.relevant", partly: "eval.rel.partly", not_relevant: "eval.rel.not_relevant", judges_disagree: "eval.rel.disagree" };
const relevance = (tr: Translate, s: string) => (RELEVANCE[s] ? tr(RELEVANCE[s]) : s.replace(/_/g, " "));
const dayOf = (language: Language) => (name: string) => {
  const m = name.match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString(localeOf(language), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : name;
};

function Section({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <section className="surface-card p-5">
      <h2 className="font-medium">{title}</h2>
      {intro && <p className="mt-1 text-sm text-muted-foreground">{intro}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Tile({ value, label, good }: { value: string; label: string; good: boolean }) {
  return (
    <SpotlightCard
      color={good ? "rgb(16 185 129)" /* emerald-500 */ : "rgb(245 158 11)" /* amber-500 */}
      className={`rounded-lg border border-t-[3px] px-3 py-2.5 shadow-[var(--card-shadow)] ${good ? "border-emerald-200 border-t-emerald-500 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:border-t-emerald-400 dark:bg-emerald-950 dark:text-emerald-200" : "border-amber-200 border-t-amber-500 bg-amber-50 text-amber-900 dark:border-amber-900 dark:border-t-amber-400 dark:bg-amber-950 dark:text-amber-200"}`}
    >
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs">{label}</div>
    </SpotlightCard>
  );
}

function List({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <p>
      <span className="text-muted-foreground">{label}: </span>
      {items.join(", ")}
    </p>
  );
}

function CaseRow({ run, title, tr }: { run: CaseRun; title: string; tr: Translate }) {
  const { market: m, deepDive: d, ask: a, integrity: i, figures: f } = run.scores;
  const companies = m ? frac(m.found.length, m.found.length + m.missed.length) : d ? frac(d.relationships.found, d.relationships.expected) : "–";
  const facts = m ? frac(m.prices.correct, m.prices.expected) : d ? frac(d.revenue.correct, d.revenue.expected) : "–";
  return (
    <details className="group border-t py-2.5 first:border-t-0">
      <summary className="grid cursor-pointer list-none grid-cols-[repeat(5,minmax(0,1fr))_1rem] sm:grid-cols-[minmax(0,1.4fr)_repeat(5,minmax(0,1fr))_1rem] items-center gap-3 text-sm [&::-webkit-details-marker]:hidden">
        <span className="col-span-6 min-w-0 sm:col-span-1">
          {title}
          {run.limitHit && <span className="ml-2 whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-900 dark:bg-amber-900 dark:text-amber-100">{tr("eval.timeLimit")}</span>}
          {run.status === "failed" && <span className="ml-2 whitespace-nowrap rounded bg-destructive/10 px-1.5 py-0.5 text-[11px] text-destructive">{tr("eval.failed")}</span>}
        </span>
        <span className="tabular-nums">{companies}</span>
        <span className="tabular-nums">{facts}</span>
        <span className="tabular-nums">{a ? frac(a.right, a.asked) : "–"}</span>
        <span className="tabular-nums">${run.usage.costUsd.toFixed(3)}</span>
        <span className="tabular-nums">{run.seconds} s</span>
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-2 space-y-1 rounded-md bg-muted/50 p-3 text-sm">
        {m && (
          <>
            <List label={tr("eval.missed")} items={m.missed} />
            <List label={tr("eval.wronglyIncluded")} items={m.wrong.map((w) => `${w.name} (${w.reason})`)} />
            <List label={tr("eval.notInKey")} items={m.notInKey} />
            <List label={tr("eval.priceDiff")} items={m.prices.wrong} />
            <List label={tr("eval.priceOtherCurrency")} items={m.prices.otherCurrency ?? []} />
          </>
        )}
        {d && (
          <>
            <List label={tr("eval.relMissed")} items={d.relationships.missing} />
            <List label={tr("eval.wrongLabel")} items={d.relationships.wrongLabel} />
            <List label={tr("eval.revenueWrong")} items={d.revenue.wrong} />
            <p>
              <span className="text-muted-foreground">{tr("eval.guessedNames")}: </span>
              {d.guessedNames.length ? d.guessedNames.join(", ") : tr("eval.none")}
              {d.oneOffSeparated !== null && (
                <span className="text-muted-foreground"> · {tr("eval.oneOffApart", { answer: tr(d.oneOffSeparated ? "eval.yes" : "eval.no") })}</span>
              )}
            </p>
          </>
        )}
        {f && f.items.length > 0 && (
          <div>
            <span className="text-muted-foreground">{tr("eval.marketFigures")}:</span>
            <ul className="mt-1 space-y-0.5 pl-4">
              {f.items.map((item, n) => (
                <li key={n} className="list-disc">
                  {item.label}
                  {item.year ? ` (${item.year})` : ""}: <strong className="font-medium">{relevance(tr, item.relevance)}</strong>
                  {item.answers?.length ? <span className="text-muted-foreground"> · {tr("eval.ofJudges", { n: item.answers.filter((x) => x.relevance === item.relevance).length, total: item.answers.length })}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        )}
        {a && <List label={tr("eval.askProblems")} items={a.problems} />}
        {i && (
          <p className="text-muted-foreground">
            {tr("eval.caseUsage", { quotes: frac(i.quotes.found, i.quotes.checked), cost: `$${run.usage.costUsd.toFixed(3)}`, seconds: run.seconds, searches: run.usage.searches, pages: run.usage.pages })}
          </p>
        )}
        {run.error && <p className="text-destructive">{run.error}</p>}
      </div>
    </details>
  );
}

/** Fixed colours per series, in order (the judges use the first three; up to six models). */
const SERIES = ["bg-[#2a78d6]", "bg-[#eb6834]", "bg-[#1baf7a]", "bg-[#eda100]", "bg-[#e87ba4]", "bg-[#6250d6]"];
const short = (model: string) => model.split("/").pop() ?? model;

/** Horizontal bars, one group per measure and one bar per series, in percent. */
function GroupedBars({ names, groups }: { names: string[]; groups: { label: string; values: (number | null)[] }[] }) {
  return (
    <figure>
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted-foreground" aria-hidden="true">
        {names.map((n, i) => (
          <span key={n} className="flex items-center gap-1.5"><i className={`inline-block size-2.5 rounded-sm ${SERIES[i % SERIES.length]}`} />{n}</span>
        ))}
      </div>
      <ul className="space-y-3">
        {groups.map((g) => (
          <li key={g.label} className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-center gap-3 text-xs sm:grid-cols-[11rem_minmax(0,1fr)]">
            <span>{g.label}</span>
            <span className="space-y-1">
              {g.values.map((v, i) => (
                <span key={i} className="flex items-center gap-2">
                  <span className={`block h-2 rounded-sm ${SERIES[i % SERIES.length]}`} style={{ width: `${v === null ? 0 : Math.max(v, 0.5) * 0.85}%` }} aria-hidden="true" />
                  <span className="tabular-nums text-muted-foreground"><span className="sr-only">{names[i]} </span>{v === null ? "–" : `${v}%`}</span>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : null);

function JudgeComparison({ judges, tr }: { judges: JudgeStat[]; tr: Translate }) {
  const names = judges.map((j) => short(j.judge));
  const rows = [
    { label: tr("eval.j.panel"), values: judges.map((j) => pct(j.agreesPanel, j.figures)) },
    { label: tr("eval.j.person"), values: judges.map((j) => (j.person ? pct(j.person.agree, j.person.rated) : null)) },
    { label: tr("eval.j.product"), values: judges.map((j) => pct(j.sameProduct, j.figures)) },
    { label: tr("eval.j.place"), values: judges.map((j) => pct(j.samePlace, j.figures)) },
    { label: tr("eval.j.year"), values: judges.map((j) => pct(j.sameYear, j.figures)) },
  ];
  const chart = (
    <>
      <GroupedBars names={names} groups={rows} />
      <h3 className="mt-6 mb-2 text-sm font-medium">{tr("eval.j.called")}</h3>
      <ul className="space-y-2 text-xs">
        {judges.map((j) => (
          <li key={j.judge} className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
            <span>{short(j.judge)}</span>
            <span className="flex h-3 gap-0.5 overflow-hidden rounded-sm" aria-label={tr("eval.j.split", { relevant: j.relevant, partly: j.partly, not: j.notRelevant })}>
              {j.relevant > 0 && <span className="bg-emerald-600" style={{ flex: j.relevant }} />}
              {j.partly > 0 && <span className="bg-muted-foreground/40" style={{ flex: j.partly }} />}
              {j.notRelevant > 0 && <span className="bg-destructive" style={{ flex: j.notRelevant }} />}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">
        <i className="mr-1 inline-block size-2.5 rounded-sm bg-emerald-600" />{tr("eval.rel.relevant")}
        <i className="mr-1 ml-3 inline-block size-2.5 rounded-sm bg-muted-foreground/40" />{tr("eval.rel.partly")}
        <i className="mr-1 ml-3 inline-block size-2.5 rounded-sm bg-destructive" />{tr("eval.rel.not_relevant")}
        {" · "}
        {judges.map((j) => `${short(j.judge)} ${j.relevant}/${j.partly}/${j.notRelevant}`).join(", ")}
      </p>
    </>
  );
  const table = (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="py-1.5 font-normal">{tr("eval.measure")}</th>
            {names.map((n) => (
              <th key={n} className="py-1.5 font-normal">{n}</th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((r) => (
            <tr key={r.label} className="border-t">
              <td className="py-1.5 pr-2">{r.label}</td>
              {r.values.map((v, i) => (
                <td key={i} className="py-1.5 pr-2">{v === null ? "–" : `${v}%`}</td>
              ))}
            </tr>
          ))}
          <tr className="border-t">
            <td className="py-1.5 pr-2">{tr("eval.j.called")}</td>
            {judges.map((j) => (
              <td key={j.judge} className="py-1.5 pr-2">{tr("eval.j.split", { relevant: j.relevant, partly: j.partly, not: j.notRelevant })}</td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
  return <ChartTableToggle chart={chart} table={table} initial="table" labels={{ chart: tr("eval.view.chart"), table: tr("eval.view.table") }} />;
}

/** The person's grade next to the panel's, figure by figure, folded away under the judges. */
function PersonRatings({ ratings, titles, tr }: { ratings: NonNullable<EvaluationPage["ratings"]>; titles: Record<string, string>; tr: Translate }) {
  return (
    <details className="group mt-5 border-t pt-3">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium [&::-webkit-details-marker]:hidden">
        {tr("eval.personTable", { agree: ratings.agree, total: ratings.rows.length })}
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1.5 font-normal">{tr("eval.col.case")}</th>
              <th className="py-1.5 font-normal">{tr("eval.col.figure")}</th>
              <th className="py-1.5 font-normal">{tr("eval.col.person")}</th>
              <th className="py-1.5 font-normal">{tr("eval.col.judges")}</th>
            </tr>
          </thead>
          <tbody>
            {ratings.rows.map((r, n) => (
              <tr key={n} className="border-t">
                <td className="py-1.5 pr-2 text-muted-foreground">{titles[r.caseId] ?? r.caseId}</td>
                <td className="py-1.5 pr-2">{r.label}</td>
                <td className="py-1.5 pr-2">{relevance(tr, r.person)}</td>
                <td className="py-1.5">
                  <span className="inline-flex items-center gap-1">
                    {r.panel ? relevance(tr, r.panel) : "–"}
                    {r.agree ? <Check className="size-3.5 text-emerald-600" aria-label={tr("eval.agrees")} /> : <X className="size-3.5 text-destructive" aria-label={tr("eval.differs")} />}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/**
 * Round 1 and every agent model's latest full round on the same cases and
 * measures, in one chart or table; the change column is round 1 to the final round.
 */
function RoundsAndModels({ first, models, final, tr, day }: { first: Round | null; models: Round[]; final: Round; tr: Translate; day: (name: string) => string }) {
  // Only models the app offers are here (loadEvaluationPage leaves the others out); the final round's model comes first.
  const series = [...(first ? [first] : []), ...(models.length ? models : [final])];
  const names = series.map((r, i) => (first && i === 0 ? `${tr("eval.round1")} · ${short(r.model)}` : i === (first ? 1 : 0) ? `${tr("eval.final")} · ${short(r.model)}` : short(r.model)));
  const rows = compareModels(series.map((r) => r.totals));
  const changes = first ? compareRounds(first.totals, final.totals) : [];
  const failed = series.slice(first ? 1 : 0).filter((m) => m.totals.failedRuns > 0);
  const chart = <GroupedBars names={names} groups={rows.filter((r) => r.bars).map((r) => ({ ...r, label: measure(tr, r.label) }))} />;
  const table = (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="py-1.5 font-normal">{tr("eval.measure")}</th>
            {names.map((n) => (
              <th key={n} className="py-1.5 pr-2 font-normal">{n}</th>
            ))}
            {first && <th className="py-1.5 font-normal">{tr("eval.change")}</th>}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((r) => {
            const c = changes.find((x) => x.label === r.label);
            return (
              <tr key={r.label} className="border-t">
                <td className="py-1.5 pr-2">{measure(tr, r.label)}</td>
                {r.shown.map((s, i) => (
                  <td key={i} className="py-1.5 pr-2">{s}</td>
                ))}
                {first && (
                  <td className={`py-1.5 ${c ? CHANGE_COLOUR[c.direction] : ""}`}>
                    {!c ? "–" : c.direction === "same" ? tr("eval.same") : c.change}
                    {c?.direction === "better" ? " ✓" : ""}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
  return (
    <>
      <ChartTableToggle chart={chart} table={table} initial="table" labels={{ chart: tr("eval.view.chart"), table: tr("eval.view.table") }} />
      {failed.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          {tr("eval.failedNote", { list: failed.map((m) => tr("eval.failedOne", { model: short(m.model), n: m.totals.failedRuns, total: m.totals.runs })).join("; ") })}
        </p>
      )}
      {first && <p className="mt-2 text-xs text-muted-foreground">{tr("eval.beforeAfterIntro", { day: day(first.name) })}</p>}
    </>
  );
}

const DEEPEVAL_ROWS = [
  ["faithfulness", "eval.deepeval.faithfulness"],
  ["answerRelevancy", "eval.deepeval.answerRelevancy"],
  ["contextualRelevancy", "eval.deepeval.contextualRelevancy"],
] as const;

function DeepEvalTable({ deepEval, tr }: { deepEval: NonNullable<EvaluationPage["deepEval"]>; tr: Translate }) {
  const { round, summary } = deepEval;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1.5 font-normal">{tr("eval.measure")}</th>
              <th className="whitespace-nowrap py-1.5 pr-2 font-normal">{tr("eval.deepeval.average")}</th>
              <th className="whitespace-nowrap py-1.5 font-normal">{tr("eval.deepeval.passed", { pass: round.threshold })}</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {DEEPEVAL_ROWS.map(([metric, label]) => {
              const m = summary.metrics[metric];
              return (
                <tr key={metric} className="border-t">
                  <td className="py-1.5 pr-2">{tr(label)}</td>
                  <td className="py-1.5 pr-2">{m.average === null ? "–" : m.average.toFixed(2)}</td>
                  <td className="py-1.5">{tr("eval.deepeval.ofN", { n: m.passed, total: m.scored })}</td>
                </tr>
              );
            })}
            <tr className="border-t">
              <td className="py-1.5 pr-2">{tr("eval.deepeval.notCovered")}</td>
              <td className="py-1.5 pr-2">–</td>
              <td className="py-1.5">{tr("eval.deepeval.ofN", { n: summary.notCovered.saidSo, total: summary.notCovered.asked })}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {tr("eval.deepeval.foot", {
          cost: round.costUsd === null ? tr("eval.deepeval.costUnknown") : `$${round.costUsd.toFixed(3)}`,
          version: round.deepevalVersion,
          date: deepEval.file,
        })}
      </p>
    </>
  );
}

const CHANGE_COLOUR = { better: "text-emerald-700 dark:text-emerald-400", worse: "text-destructive", same: "text-muted-foreground", unknown: "text-muted-foreground" };

export function EvaluationView({ data, tr, language }: { data: EvaluationPage | null; tr: Translate; language: Language }) {
  if (!data) {
    return (
      <section className="surface-card p-6">
        <h1 className="text-xl font-semibold">{tr("eval.none.title")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {tr("eval.none.text")} <code className="rounded bg-muted px-1">npm run eval:live</code>
        </p>
      </section>
    );
  }
  const day = dayOf(language);
  const { final, first, titles, ratings } = data;
  const tot = final.totals;
  const recall = tot.recall === null ? "–" : `${Math.round(tot.recall * 100)}%`;
  const judges = final.runs.find((r) => r.scores.figures?.judges?.length)?.scores.figures?.judges ?? [];
  const range = costRange(data.models);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">{tr("eval.title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{tr("eval.subtitle", { day: day(final.name), n: tot.runs, model: short(final.model) })}</p>
      </header>

      <Section title={tr("eval.headline")} intro={tr("eval.headlineIntro")}>
        <SpotlightGrid className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          <Tile value={String(tot.wrongCompanies)} label={tr("eval.tile.wrong")} good={tot.wrongCompanies === 0} />
          <Tile value={String(tot.guessedNames)} label={tr("eval.tile.guessed")} good={tot.guessedNames === 0} />
          <Tile value={tot.revenue} label={tr("eval.tile.revenue")} good={tot.revenue === "100%"} />
          <Tile value={tot.quotes} label={tr("eval.tile.quotes")} good={tot.quotes === "100%"} />
          <Tile value={recall} label={tr("eval.tile.companies")} good={(tot.recall ?? 0) >= 0.8} />
          <Tile value={tot.ask} label={tr("eval.tile.ask")} good={tot.ask === "100%"} />
          <Tile value={tot.prices} label={tr("eval.tile.prices")} good={tot.prices === "100%"} />
        </SpotlightGrid>
      </Section>

      <Section title={tr("eval.measured")}>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>{tr("eval.measured1")}</li>
          <li>{tr("eval.measured2")}</li>
          <li>{tr("eval.measured3")}</li>
          <li>{tr("eval.measured4")}</li>
        </ul>
      </Section>

      <Section title={tr("eval.perCase")} intro={tr("eval.perCaseIntro")}>
        {/* Narrow screens: the case name on its own line, the three numbers in equal columns below it, so every language's column names fit. */}
        <div className="grid grid-cols-[repeat(5,minmax(0,1fr))_1rem] sm:grid-cols-[minmax(0,1.4fr)_repeat(5,minmax(0,1fr))_1rem] gap-3 pb-1 text-xs text-muted-foreground">
          <span className="hidden sm:block">{tr("eval.col.case")}</span>
          <span>{tr("eval.col.companies")}</span>
          <span>{tr("eval.col.prices")}</span>
          <span>{tr("eval.col.ask")}</span>
          <span>{tr("eval.col.cost")}</span>
          <span>{tr("eval.col.time")}</span>
          <span />
        </div>
        {final.runs.map((r) => (
          <CaseRow key={r.caseId} run={r} title={titles[r.caseId] ?? r.caseId} tr={tr} />
        ))}
      </Section>

      {data.judges.length > 0 && (
        <Section
          title={tr("eval.judgesPerson")}
          intro={[
            ratings && tr("eval.judgesPersonIntro", { n: judges.length || 3, names: judges.length ? ` (${judges.map((j) => short(j)).join(", ")})` : "", agree: ratings.agree, total: ratings.rows.length }),
            tr("eval.judgesComparedIntro", { n: data.judges[0].figures }),
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <JudgeComparison judges={data.judges} tr={tr} />
          {ratings && <PersonRatings ratings={ratings} titles={titles} tr={tr} />}
        </Section>
      )}

      {(first || data.models.length > 1) && (
        <Section title={tr("eval.roundsModels")} intro={tr("eval.modelsComparedIntro", { n: tot.runs })}>
          <RoundsAndModels first={first} models={data.models} final={final} tr={tr} day={day} />
        </Section>
      )}

      {data.deepEval && (
        <Section title={tr("eval.deepeval.title")} intro={tr(data.deepEval.round.reask ? "eval.deepeval.introReask" : "eval.deepeval.intro", { round: data.deepEval.round.round, judge: short(data.deepEval.round.judge) })}>
          <DeepEvalTable deepEval={data.deepEval} tr={tr} />
        </Section>
      )}

      <Section title={tr("eval.stillWeak")}>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>{tr("eval.weak1", { recall })}</li>
          <li>{tr("eval.weak2")}</li>
          <li>{tr("eval.weak3")}</li>
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">
          {tr("eval.costLine", { model: short(final.model), cost: `$${tot.avgCostUsd.toFixed(3)}`, seconds: tot.avgSeconds })}
          {range &&
            ` ${tr("eval.costRange", { low: `$${range.low.cost.toFixed(3)}`, lowModel: short(range.low.model), high: `$${range.high.cost.toFixed(3)}`, highModel: short(range.high.model) })}`}{" "}
          {tr("eval.runIt")} <code className="rounded bg-muted px-1">npm run eval:live</code>
        </p>
      </Section>
    </div>
  );
}
