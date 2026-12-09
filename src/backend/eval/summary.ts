import type { CaseRun } from "@/backend/eval/run";

/**
 * The results table: one row per run, then the totals over runs whose key a
 * person has checked. Draft keys are shown but marked and not counted.
 */

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "–");
const frac = (n: number, d: number) => (d ? `${n}/${d}` : "–");

export function resultRow(r: CaseRun): string[] {
  const i = r.scores.integrity;
  const m = r.scores.market;
  const d = r.scores.deepDive;
  const a = r.scores.ask;
  return [
    `${r.caseId}${r.keyStatus === "draft" ? " (draft key)" : ""}`,
    r.status + (r.limitHit ? " (limit)" : ""),
    m ? `${frac(m.found.length, m.found.length + m.missed.length)} found, ${m.wrong.length} wrong` : d ? `labels ${frac(d.relationships.labelCorrect, d.relationships.found)}, found ${frac(d.relationships.found, d.relationships.expected)}` : "–",
    m ? frac(m.prices.correct, m.prices.expected) : d ? `${frac(d.revenue.correct, d.revenue.expected)}${d.oneOffSeparated === false ? ", one-off not apart" : ""}` : "–",
    d ? String(d.guessedNames.length) : "–",
    i ? `${frac(i.quotes.found, i.quotes.checked)}` : "–",
    i ? `${pct(i.numbersBacked, i.facts)}` : "–",
    r.scores.figures ? `${r.scores.figures.relevant}/${r.scores.figures.figures} (+${r.scores.figures.partly} partly${r.scores.figures.disagree ? `, ${r.scores.figures.disagree} disputed` : ""})` : "–",
    a ? `${frac(a.right, a.asked)}${a.gaps?.length ? ` (${a.gaps.length} gap)` : ""}` : "–",
    `$${r.usage.costUsd.toFixed(3)}`,
    `${r.seconds} s`,
    `${r.usage.searches}/${r.usage.pages}/${r.usage.credits}`,
  ];
}

export const RESULT_HEADER = [
  "Case",
  "Status",
  "Companies",
  "Prices / revenue",
  "Guessed names",
  "Quotes re-found",
  "Numbers backed",
  "Figures relevant",
  "Ask",
  "Model cost",
  "Time",
  "Searches/pages/credits",
];

export function markdownTable(rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [line(RESULT_HEADER), line(RESULT_HEADER.map(() => "---")), ...rows.map(line)].join("\n");
}

export interface Totals {
  figures: string;
  runs: number;
  checkedRuns: number;
  failedRuns: number;
  recall: number | null;
  wrongCompanies: number;
  prices: string;
  revenue: string;
  labels: string;
  guessedNames: number;
  quotes: string;
  numbers: string;
  ask: string;
  /** EU funding projects found / expected, and organisations wrongly matched. */
  euFunding?: string;
  avgCostUsd: number;
  avgSeconds: number;
}

/** Totals over the runs whose key is checked. */
export function totals(runs: CaseRun[]): Totals {
  const checked = runs.filter((r) => r.keyStatus === "checked");
  const sum = (f: (r: CaseRun) => number) => checked.reduce((s, r) => s + f(r), 0);
  const market = checked.filter((r) => r.scores.market);
  const found = sum((r) => r.scores.market?.found.length ?? 0);
  const expected = sum((r) => (r.scores.market ? r.scores.market.found.length + r.scores.market.missed.length : 0));
  const figs = checked.map((r) => r.scores.figures).filter((f): f is NonNullable<typeof f> => Boolean(f));
  const allFigures = figs.reduce((s, f) => s + f.figures, 0);
  const fsum = (k: "relevant" | "partly" | "notRelevant" | "disagree" | "allAgree") => figs.reduce((s, f) => s + (f[k] ?? 0), 0);
  return {
    figures: allFigures
      ? `${pct(fsum("relevant"), allFigures)} relevant, ${pct(fsum("partly"), allFigures)} partly, ${pct(fsum("notRelevant"), allFigures)} not relevant, ${pct(fsum("disagree"), allFigures)} disputed (${allFigures} figures; all judges agreed on ${pct(fsum("allAgree"), allFigures)}; judges: ${figs[0].judges?.join(", ") ?? "one"})`
      : "–",
    runs: runs.length,
    checkedRuns: checked.length,
    failedRuns: runs.filter((r) => r.status === "failed").length,
    recall: market.length && expected ? found / expected : null,
    wrongCompanies: sum((r) => r.scores.market?.wrong.length ?? 0),
    prices: pct(sum((r) => r.scores.market?.prices.correct ?? 0), sum((r) => r.scores.market?.prices.expected ?? 0)),
    revenue: pct(sum((r) => r.scores.deepDive?.revenue.correct ?? 0), sum((r) => r.scores.deepDive?.revenue.expected ?? 0)),
    labels: pct(sum((r) => r.scores.deepDive?.relationships.labelCorrect ?? 0), sum((r) => r.scores.deepDive?.relationships.found ?? 0)),
    guessedNames: sum((r) => r.scores.deepDive?.guessedNames.length ?? 0),
    quotes: pct(sum((r) => r.scores.integrity?.quotes.found ?? 0), sum((r) => r.scores.integrity?.quotes.checked ?? 0)),
    numbers: pct(sum((r) => r.scores.integrity?.numbersBacked ?? 0), sum((r) => r.scores.integrity?.facts ?? 0)),
    ask: pct(sum((r) => r.scores.ask?.right ?? 0), sum((r) => r.scores.ask?.asked ?? 0)),
    euFunding: checked.some((r) => r.scores.euFunding)
      ? `${sum((r) => r.scores.euFunding?.found ?? 0)}/${sum((r) => r.scores.euFunding?.expected ?? 0)} projects found, ${sum((r) => r.scores.euFunding?.wrongMatch.length ?? 0)} wrong matches`
      : "–",
    avgCostUsd: runs.length ? runs.reduce((s, r) => s + r.usage.costUsd, 0) / runs.length : 0,
    avgSeconds: runs.length ? Math.round(runs.reduce((s, r) => s + r.seconds, 0) / runs.length) : 0,
  };
}

/** The results page in Markdown: table, totals over checked keys, and what to look at per run. */
export function resultsMarkdown(stamp: string, model: string, runs: CaseRun[]): string {
  const t = totals(runs);
  return [
    `# Evaluation run ${stamp}`,
    "",
    `Model: ${model}. ${runs.length} run(s); ${t.checkedRuns} with a checked key count in the totals.`,
    "",
    markdownTable(runs.map(resultRow)),
    "",
    "## Totals (checked keys only)",
    "",
    `- Companies found (recall): ${t.recall === null ? "–" : `${Math.round(t.recall * 100)}%`}; wrong companies included: ${t.wrongCompanies}`,
    `- Prices correct: ${t.prices}; revenue figures correct: ${t.revenue}; relationship labels correct: ${t.labels}`,
    `- Guessed customer names: ${t.guessedNames}`,
    `- Quotes found again in the text read: ${t.quotes}; facts whose numbers are in their quote: ${t.numbers}`,
    `- Market figures: ${t.figures}`,
    `- Ask: ${t.ask} right`,
    `- EU funding (CORDIS): ${t.euFunding ?? "–"}`,
    `- Failed runs: ${t.failedRuns}; average model cost $${t.avgCostUsd.toFixed(3)}; average time ${t.avgSeconds} s`,
    "",
    "## Details",
    "",
    ...runs.flatMap((r) => [
      `### ${r.caseId} (${r.runId})`,
      ...(r.scores.market
        ? [
            `- Missed: ${r.scores.market.missed.join(", ") || "none"}`,
            `- Wrongly included: ${r.scores.market.wrong.map((w) => `${w.name} (${w.reason})`).join(", ") || "none"}`,
            `- Included, not in the key (to look at): ${r.scores.market.notInKey.join(", ") || "none"}`,
            `- Price differences: ${r.scores.market.prices.wrong.join("; ") || "none"}`,
            `- Right amount, other currency (not counted as right): ${r.scores.market.prices.otherCurrency?.join("; ") || "none"}`,
          ]
        : []),
      ...(r.scores.figures?.items.length
        ? [
            "- Market figures:",
            ...r.scores.figures.items.map(
              (f) =>
                `  - ${f.label}${f.year ? ` (${f.year})` : ""}: **${f.relevance.replace(/_/g, " ")}**${f.answers?.length ? ` — ${f.answers.map((a) => `${a.judge.split("/")[1]}: ${a.product} product, ${a.place.replace(/_/g, " ")}`).join("; ")}` : ""}${f.missing?.length ? ` (no answer: ${f.missing.join(", ")})` : ""}`,
            ),
          ]
        : []),
      ...(r.scores.deepDive
        ? [
            `- Revenue wrong: ${r.scores.deepDive.revenue.wrong.join("; ") || "none"}; periods not in the key: ${r.scores.deepDive.revenue.periodsNotInKey.join(", ") || "none"}`,
            `- Relationships missing: ${r.scores.deepDive.relationships.missing.join(", ") || "none"}; wrong label: ${r.scores.deepDive.relationships.wrongLabel.join("; ") || "none"}`,
            `- Guessed names: ${r.scores.deepDive.guessedNames.join(", ") || "none"}`,
          ]
        : []),
      ...(r.scores.euFunding
        ? [
            `- EU funding: ${r.scores.euFunding.found}/${r.scores.euFunding.expected} found; missed: ${r.scores.euFunding.missed.join(", ") || "none"}; wrong amount: ${r.scores.euFunding.wrongAmount.join("; ") || "none"}; wrong match: ${r.scores.euFunding.wrongMatch.join("; ") || "none"}; not in the key (to look at): ${r.scores.euFunding.notInKey.join("; ") || "none"}`,
          ]
        : []),
      ...(r.scores.integrity?.quotes.notFound.length ? [`- Quotes not found again: ${r.scores.integrity.quotes.notFound.join("; ")}`] : []),
      ...(r.scores.ask?.problems.length ? [`- Ask problems: ${r.scores.ask.problems.join("; ")}`] : []),
      ...(r.scores.ask?.gaps?.length ? [`- Questions the report has no facts for (gaps, not counted): ${r.scores.ask.gaps.join("; ")}`] : []),
      ...(r.error ? [`- Error: ${r.error}`] : []),
      "",
    ]),
  ].join("\n");
}
