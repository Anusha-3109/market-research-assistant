import { Check, ChevronDown, X } from "lucide-react";
import { isAgentModel } from "@/lib/agent/models";
import type { CaseRun } from "@/lib/eval/run";
import { compareModels, compareRounds, costRange, type ChangeRow, type EvaluationPage, type JudgeStat, type Round } from "@/lib/eval/results-page";

/** The Evaluation page: read-only, from the saved result files. Nothing here runs an evaluation. */

const frac = (n: number, d: number) => (d ? `${n}/${d}` : "–");
const words = (s: string) => s.replace(/_/g, " ");
const day = (name: string) => {
  const m = name.match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : name;
};

function Section({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <h2 className="font-medium">{title}</h2>
      {intro && <p className="mt-1 text-sm text-muted-foreground">{intro}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Tile({ value, label, good }: { value: string; label: string; good: boolean }) {
  return (
    <div className={`rounded-lg px-3 py-2.5 ${good ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" : "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200"}`}>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs">{label}</div>
    </div>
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

function CaseRow({ run, title }: { run: CaseRun; title: string }) {
  const { market: m, deepDive: d, ask: a, integrity: i, figures: f } = run.scores;
  const companies = m ? frac(m.found.length, m.found.length + m.missed.length) : d ? frac(d.relationships.found, d.relationships.expected) : "–";
  const facts = m ? frac(m.prices.correct, m.prices.expected) : d ? frac(d.revenue.correct, d.revenue.expected) : "–";
  return (
    <details className="group border-t py-2.5 first:border-t-0">
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_1rem] items-center gap-2 text-sm [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          {title}
          {run.limitHit && <span className="ml-2 whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-900 dark:bg-amber-900 dark:text-amber-100">time limit</span>}
          {run.status === "failed" && <span className="ml-2 whitespace-nowrap rounded bg-destructive/10 px-1.5 py-0.5 text-[11px] text-destructive">failed</span>}
        </span>
        <span className="tabular-nums">{companies}</span>
        <span className="tabular-nums">{facts}</span>
        <span className="tabular-nums">{a ? frac(a.right, a.asked) : "–"}</span>
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-2 space-y-1 rounded-md bg-muted/50 p-3 text-sm">
        {m && (
          <>
            <List label="Missed" items={m.missed} />
            <List label="Wrongly included" items={m.wrong.map((w) => `${w.name} (${w.reason})`)} />
            <List label="Found, not in the key (to look at)" items={m.notInKey} />
            <List label="Price differences" items={m.prices.wrong} />
          </>
        )}
        {d && (
          <>
            <List label="Relationships missed" items={d.relationships.missing} />
            <List label="Wrong label" items={d.relationships.wrongLabel} />
            <List label="Revenue wrong" items={d.revenue.wrong} />
            <p>
              <span className="text-muted-foreground">Guessed customer names: </span>
              {d.guessedNames.length ? d.guessedNames.join(", ") : "none"}
              {d.oneOffSeparated !== null && <span className="text-muted-foreground"> · one-off payment kept apart: {d.oneOffSeparated ? "yes" : "no"}</span>}
            </p>
          </>
        )}
        {f && f.items.length > 0 && (
          <div>
            <span className="text-muted-foreground">Market figures:</span>
            <ul className="mt-1 space-y-0.5 pl-4">
              {f.items.map((item, n) => (
                <li key={n} className="list-disc">
                  {item.label}
                  {item.year ? ` (${item.year})` : ""}: <strong className="font-medium">{words(item.relevance)}</strong>
                  {item.answers?.length ? <span className="text-muted-foreground"> · {item.answers.filter((x) => x.relevance === item.relevance).length} of {item.answers.length} judges</span> : null}
                </li>
              ))}
            </ul>
          </div>
        )}
        {a && <List label="Ask problems" items={a.problems} />}
        {i && (
          <p className="text-muted-foreground">
            Quotes found again {frac(i.quotes.found, i.quotes.checked)} · ${run.usage.costUsd.toFixed(3)} · {run.seconds} s · {run.usage.searches} searches, {run.usage.pages} pages
          </p>
        )}
        {run.error && <p className="text-destructive">{run.error}</p>}
      </div>
    </details>
  );
}

function Bars({ rows }: { rows: ChangeRow[] }) {
  const bars = rows.filter((r) => r.bars);
  return (
    <figure>
      <div className="mb-3 flex gap-4 text-xs text-muted-foreground" aria-hidden="true">
        <span className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-sm bg-muted-foreground/40" />Round 1</span>
        <span className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-sm bg-emerald-600" />Final</span>
      </div>
      <ul className="space-y-2.5">
        {bars.map((r) => (
          <li key={r.label} className="grid grid-cols-[8.5rem_minmax(0,1fr)_5.5rem] items-center gap-3 text-xs sm:grid-cols-[11rem_minmax(0,1fr)_6rem]">
            <span>{r.label}</span>
            <span className="space-y-1" aria-hidden="true">
              <span className="block h-2 rounded-sm bg-muted-foreground/40" style={{ width: `${Math.max(r.bars!.first, 0.5)}%` }} />
              <span className="block h-2 rounded-sm bg-emerald-600" style={{ width: `${Math.max(r.bars!.final, 0.5)}%` }} />
            </span>
            <span className="tabular-nums text-muted-foreground">
              <span className="sr-only">Round 1 </span>{r.first} → <span className="sr-only">final </span>{r.final}
            </span>
          </li>
        ))}
      </ul>
    </figure>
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

function JudgeComparison({ judges }: { judges: JudgeStat[] }) {
  const names = judges.map((j) => short(j.judge));
  const rows = [
    { label: "Agrees with the panel", values: judges.map((j) => pct(j.agreesPanel, j.figures)) },
    { label: "Agrees with the person", values: judges.map((j) => (j.person ? pct(j.person.agree, j.person.rated) : null)) },
    { label: "Reads the product the same", values: judges.map((j) => pct(j.sameProduct, j.figures)) },
    { label: "Reads the place the same", values: judges.map((j) => pct(j.samePlace, j.figures)) },
    { label: "Reads the year the same", values: judges.map((j) => pct(j.sameYear, j.figures)) },
  ];
  return (
    <>
      <GroupedBars names={names} groups={rows} />
      <h3 className="mt-6 mb-2 text-sm font-medium">What each judge called the figures</h3>
      <ul className="space-y-2 text-xs">
        {judges.map((j) => (
          <li key={j.judge} className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
            <span>{short(j.judge)}</span>
            <span className="flex h-3 gap-0.5 overflow-hidden rounded-sm" aria-label={`${j.relevant} relevant, ${j.partly} partly, ${j.notRelevant} not relevant`}>
              {j.relevant > 0 && <span className="bg-emerald-600" style={{ flex: j.relevant }} />}
              {j.partly > 0 && <span className="bg-muted-foreground/40" style={{ flex: j.partly }} />}
              {j.notRelevant > 0 && <span className="bg-destructive" style={{ flex: j.notRelevant }} />}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">
        <i className="mr-1 inline-block size-2.5 rounded-sm bg-emerald-600" />relevant
        <i className="mr-1 ml-3 inline-block size-2.5 rounded-sm bg-muted-foreground/40" />partly
        <i className="mr-1 ml-3 inline-block size-2.5 rounded-sm bg-destructive" />not relevant
        {" · "}
        {judges.map((j) => `${short(j.judge)} ${j.relevant}/${j.partly}/${j.notRelevant}`).join(", ")}
      </p>
    </>
  );
}

function ModelComparison({ models }: { models: Round[] }) {
  // Models evaluated but not offered in the app are marked, so their numbers are not read as a recommendation.
  const names = models.map((m) => `${short(m.model)}${isAgentModel(m.model) ? "" : " (not offered)"}`);
  const rows = compareModels(models.map((m) => m.totals));
  const failed = models.filter((m) => m.totals.failedRuns > 0);
  return (
    <>
      <GroupedBars names={names} groups={rows.filter((r) => r.bars)} />
      {failed.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Percentages count only the runs that finished.{" "}
          {failed.map((m) => `${short(m.model)}: ${m.totals.failedRuns} of ${m.totals.runs} runs failed`).join("; ")}.
          Only models whose round worked are offered in the app.
        </p>
      )}
      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1.5 font-normal">Measure</th>
              {names.map((n) => (
                <th key={n} className="py-1.5 font-normal">{n}</th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((r) => (
              <tr key={r.label} className="border-t">
                <td className="py-1.5 pr-2">{r.label}</td>
                {r.shown.map((s, i) => (
                  <td key={i} className="py-1.5 pr-2">{s}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const CHANGE_COLOUR = { better: "text-emerald-700 dark:text-emerald-400", worse: "text-destructive", same: "text-muted-foreground", unknown: "text-muted-foreground" };

function ChangeTable({ rows }: { rows: ChangeRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="py-1.5 font-normal">Measure</th>
            <th className="py-1.5 font-normal">Round 1</th>
            <th className="py-1.5 font-normal">Final</th>
            <th className="py-1.5 font-normal">Change</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((r) => (
            <tr key={r.label} className="border-t">
              <td className="py-1.5 pr-2">{r.label}</td>
              <td className="py-1.5 pr-2">{r.first}</td>
              <td className="py-1.5 pr-2">{r.final}</td>
              <td className={`py-1.5 ${CHANGE_COLOUR[r.direction]}`}>{r.direction === "same" ? "same" : r.change}{r.direction === "better" ? " ✓" : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EvaluationView({ data }: { data: EvaluationPage | null }) {
  if (!data) {
    return (
      <section className="rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-semibold">No evaluation yet</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Run one from the terminal with <code className="rounded bg-muted px-1">npm run eval:live</code> (about $0.25). Its results appear here.
        </p>
      </section>
    );
  }
  const { final, first, titles, ratings } = data;
  const t = final.totals;
  const recall = t.recall === null ? "–" : `${Math.round(t.recall * 100)}%`;
  const judges = final.runs.find((r) => r.scores.figures?.judges?.length)?.scores.figures?.judges ?? [];
  const changes = first ? compareRounds(first.totals, t) : [];
  const range = costRange(data.models);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">How well Markavi does its job</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {day(final.name)} · {t.runs} cases, each with an answer key a person checked against the companies&apos; own pages and SEC filings · model {final.model.split("/").pop()}
        </p>
      </header>

      <Section title="The headline" intro="Green: what Markavi gets right every time. Amber: what still needs work.">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          <Tile value={String(t.wrongCompanies)} label="wrong companies" good={t.wrongCompanies === 0} />
          <Tile value={String(t.guessedNames)} label="guessed names" good={t.guessedNames === 0} />
          <Tile value={t.revenue} label="revenue right" good={t.revenue === "100%"} />
          <Tile value={t.quotes} label="quotes found again" good={t.quotes === "100%"} />
          <Tile value={recall} label="companies found" good={(t.recall ?? 0) >= 0.8} />
          <Tile value={t.ask} label="Ask right" good={t.ask === "100%"} />
          <Tile value={t.prices} label="prices right" good={t.prices === "100%"} />
        </div>
      </Section>

      <Section title="How it is measured">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>Five cases: three markets (meeting assistants and doctors&apos; transcription in Germany, support chatbots in the Netherlands) and two listed companies (Cerence, SoundHound).</li>
          <li>Each run is scored by code against its key: companies found and wrongly included, prices, revenue per period, relationship labels, and names never guessed.</li>
          <li>Every quote is looked for again in the text the run actually read, and every number in a fact must be in its quote.</li>
          <li>Five questions per case test Ask: it must answer from the report, or say the report does not cover it.</li>
        </ul>
      </Section>

      <Section title="Results per case" intro="Open a case to see what it missed and what to look at.">
        <div className="grid grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_1rem] gap-2 pb-1 text-xs text-muted-foreground">
          <span>Case</span>
          <span>Companies</span>
          <span>Prices / revenue</span>
          <span>Ask</span>
          <span />
        </div>
        {final.runs.map((r) => (
          <CaseRow key={r.caseId} run={r} title={titles[r.caseId] ?? r.caseId} />
        ))}
      </Section>

      {ratings && (
        <Section
          title="The judges and a person"
          intro={`Market figures are graded by ${judges.length ? judges.length : "three"} models from different companies${judges.length ? ` (${judges.map((j) => j.split("/").pop()).join(", ")})` : ""}; a fixed rule in code turns their answers into relevant, partly or not relevant. A person graded the same figures: they agree on ${ratings.agree} of ${ratings.rows.length}.`}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1.5 font-normal">Figure</th>
                  <th className="py-1.5 font-normal">Person</th>
                  <th className="py-1.5 font-normal">Judges</th>
                </tr>
              </thead>
              <tbody>
                {ratings.rows.map((r, n) => (
                  <tr key={n} className="border-t">
                    <td className="py-1.5 pr-2">{r.label}</td>
                    <td className="py-1.5 pr-2">{words(r.person)}</td>
                    <td className="py-1.5">
                      <span className="inline-flex items-center gap-1">
                        {r.panel ? words(r.panel) : "–"}
                        {r.agree ? <Check className="size-3.5 text-emerald-600" aria-label="agrees" /> : <X className="size-3.5 text-destructive" aria-label="differs" />}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {data.judges.length > 0 && (
        <Section
          title="The three judges compared"
          intro={`Each judge's answers next to the panel's majority, over every market figure in every saved round (${data.judges[0].figures} figures), and next to the person's ratings.`}
        >
          <JudgeComparison judges={data.judges} />
        </Section>
      )}

      {data.models.length > 1 && (
        <Section
          title="Agent models compared"
          intro={`The same ${t.runs} cases, run by each model that wrote the research (its latest full round); each round is checked to have used only its own model. The judges stay the same for every model; they grade only the market figures, everything else is scored by code.`}
        >
          <ModelComparison models={data.models} />
        </Section>
      )}

      {first && (
        <Section title="Before and after" intro={`Round 1 (${day(first.name)}) next to the final round. What changed: Markavi now reads a site's country section (/de, /nl) and the country's pricing page before leaving a company out, and leaves out market figures for another market.`}>
          <Bars rows={changes} />
          <div className="mt-5">
            <ChangeTable rows={changes} />
          </div>
        </Section>
      )}

      <Section title="Still weak">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>Companies found is {recall}: most missed companies are cut by the country check or never become candidates.</li>
          <li>Prices are rarely right: some sites pick the currency by the visitor&apos;s location, many medical tools say &quot;contact sales&quot;, and the Dutch run can hit the five-minute limit before reading prices.</li>
          <li>Results vary from run to run, and the deep-dive finds few of SoundHound&apos;s partners and customers.</li>
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">
          Model cost per run in this round ({short(final.model)}): ${t.avgCostUsd.toFixed(3)}, {t.avgSeconds} s.
          {range && ` Across the models compared: $${range.low.cost.toFixed(3)} (${short(range.low.model)}) to $${range.high.cost.toFixed(3)} (${short(range.high.model)}).`}{" "}
          A full evaluation runs from the terminal: <code className="rounded bg-muted px-1">npm run eval:live</code>.
        </p>
      </Section>
    </div>
  );
}
