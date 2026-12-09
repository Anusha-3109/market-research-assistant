/**
 * Runs the research workflows for real (OpenRouter, Firecrawl, SEC).
 *
 *   npm run demo:research                      both runs, asks you at each pause
 *   npm run demo:research -- --auto            both runs, approves everything
 *   npm run demo:research -- --only deep_dive  only the Cerence deep-dive
 *   npm run demo:research -- --only market     only the market run
 *
 * Each run costs a few cents of model calls and roughly 20-35 Firecrawl credits.
 */
import { createInterface } from "node:readline/promises";
import { awaitAllCallbacks } from "@langchain/core/callbacks/promises";
import { getConfig, prepareTracing } from "@/backend/config";
import type { SaveRequest } from "@/backend/agent/common";
import type { DeepDiveReviewDecision, DeepDiveReviewRequest } from "@/backend/agent/deep-dive";
import type { MarketReviewDecision, MarketReviewRequest } from "@/backend/agent/market";
import { ResearchRunner, type Decision, type RunView } from "@/backend/agent/runner";
import type { DeepDiveReport, MarketReport, Report } from "@/backend/report/schema";

const args = process.argv.slice(2);
const auto = args.includes("--auto") || !process.stdin.isTTY;
const only = args[args.indexOf("--only") + 1];
const rl = auto ? null : createInterface({ input: process.stdin, output: process.stdout });
const say = (s = "") => console.log(s);
const cut = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n)}…` : s);

async function ask(question: string): Promise<string> {
  if (!rl) {
    say(`${question} [auto: Enter]`);
    return "";
  }
  return (await rl.question(`${question} `)).trim();
}

async function decide(view: RunView): Promise<Decision> {
  const p = view.pending!;
  if (p.kind === "save") {
    const s = p as SaveRequest;
    say(`\n--- Approval to save: "${s.title}"`);
    say(`Counts: ${JSON.stringify(s.counts)}`);
    if (s.limitHit) say(`Limit: ${s.limitHit}`);
    if (s.removed.length) say(`Removed by the final check:\n${s.removed.map((r) => `  - ${cut(r, 200)}`).join("\n")}`);
    if (s.dropped.length)
      say(
        `Left out while researching (${s.dropped.length}):\n${s.dropped
          .slice(0, 8)
          .map((d) => `  - ${cut(d, 200)}`)
          .join("\n")}`,
      );
    const answer = await ask("Save this report? Enter = yes, n = no, or type a new title:");
    if (answer.toLowerCase() === "n") return { save: false };
    return { save: true, ...(answer && answer.toLowerCase() !== "y" ? { title: answer } : {}) };
  }
  if ((p as MarketReviewRequest).mode === "market") {
    const r = p as MarketReviewRequest;
    say(`\n--- Review: competitors for ${r.product} in ${r.country}`);
    for (const c of r.competitors) {
      say(`  ${c.id} ${c.included ? "✓" : "✗"} ${c.name} — ${c.website ?? "no website"}${c.included ? "" : ` (${c.reason})`}`);
      for (const q of c.evidence) say(`       “${cut(q, 120)}”`);
    }
    if (r.limitHit) say(`Limit: ${r.limitHit}`);
    const answer = await ask("Enter = approve, c = cancel, 'remove C1,C2', or 'add Name|https://site':");
    if (answer === "c") return { action: "cancel" } satisfies MarketReviewDecision;
    if (answer.startsWith("remove "))
      return {
        action: "approve",
        remove: answer
          .slice(7)
          .split(",")
          .map((s) => s.trim()),
      };
    if (answer.startsWith("add ")) {
      const [name, website] = answer.slice(4).split("|");
      return { action: "approve", add: [{ name: name.trim(), website: website?.trim() || null }] };
    }
    return { action: "approve" };
  }
  const r = p as DeepDiveReviewRequest;
  say(`\n--- Review: companies around ${r.company}`);
  for (const x of r.relationships) say(`  ${x.index}. ${x.company}: ${x.type} — “${cut(x.quote, 110)}” (${cut(x.source, 60)})`);
  say(`Customer wins:`);
  for (const w of r.customerWins)
    say(`  - ${w.customer}${w.named ? "" : " (not named by the source)"}: ${w.product} — “${cut(w.quote, 110)}”`);
  if (r.limitHit) say(`Limit: ${r.limitHit}`);
  const answer = await ask("Enter = approve, c = cancel, 'remove 0,2', 'label 1 partner', or 'add Company':");
  if (answer === "c") return { action: "cancel" } satisfies DeepDiveReviewDecision;
  if (answer.startsWith("remove "))
    return {
      action: "approve",
      remove: answer
        .slice(7)
        .split(",")
        .map((s) => Number(s.trim())),
    };
  if (answer.startsWith("label ")) {
    const [, index, type] = answer.split(/\s+/);
    return { action: "approve", relabel: [{ index: Number(index), type: type as "competitor" }] };
  }
  if (answer.startsWith("add ")) return { action: "approve", add: [answer.slice(4).trim()] };
  return { action: "approve" };
}

function printReport(report: Report) {
  const src = (id: string) => report.sources.find((s) => s.id === id);
  const cite = (ids: string[]) => ids.map((id) => `${id} ${src(id)?.site ?? "?"}${src(id)?.official ? " (official)" : ""}`).join(", ");
  say(`\n=== Report: ${report.title} (${report.sources.length} sources)`);
  if (report.mode === "market") {
    const b = (report as MarketReport).body;
    say("Competitors:");
    for (const c of b.competitors)
      say(`  ${c.included ? "✓" : "✗"} ${c.name}${c.included ? ` [${cite(c.sellsProduct!.sourceIds)}]` : ` — ${c.droppedReason}`}`);
    say("Prices:");
    for (const p of b.prices) {
      const name = b.competitors.find((c) => c.id === p.competitorId)?.name;
      say(
        p.status === "found"
          ? `  ${name}: ${p.plan} ${p.amount} ${p.currency} ${p.period} — “${cut(p.fact!.quote, 80)}” [${cite(p.fact!.sourceIds)}]`
          : `  ${name}: not found`,
      );
    }
    say("Market figures (estimates):");
    for (const m of b.marketFigures) say(`  ${m.label}: ${m.amount ?? "?"} ${m.unit} (${m.year ?? "?"}) [${cite(m.fact.sourceIds)}]`);
    say("Trends:");
    for (const t of b.trends) say(`  ${t.claim} [${cite(t.sourceIds)}]`);
    say("SWOT (analysis):");
    for (const [k, items] of Object.entries(b.swot)) for (const a of items) say(`  ${k}: ${a.text} (rests on ${a.basedOn.join(", ")})`);
  } else {
    const b = (report as DeepDiveReport).body;
    say(`Company: ${b.company.name} (${b.company.ticker}, CIK ${b.company.cik})`);
    say("Revenue:");
    for (const r of b.revenue) say(`  ${r.period}: ${r.label} $${r.amount}M [${r.type}] [${cite(r.fact.sourceIds)}]`);
    for (const d of b.derived) say(`  Derived: ${d.claim}: $${d.amount}M (${d.formula})`);
    say("Relationships:");
    for (const r of b.relationships) say(`  ${r.company}: ${r.type} — “${cut(r.fact.quote, 90)}” [${cite(r.fact.sourceIds)}]`);
    say("Customer wins:");
    for (const w of b.customerWins)
      say(`  ${w.customerName ?? `${w.customerDescription} (unnamed)`}: ${w.product} [${cite(w.fact.sourceIds)}]`);
    say("Events:");
    for (const e of b.events) say(`  ${e.date} ${e.type}: ${e.fact.claim}`);
    say("Where a small company could fit (analysis):");
    for (const a of b.openings.smallCompany) say(`  - ${a.text} (rests on ${a.basedOn.join(", ")})`);
    say("Only for large companies (analysis):");
    for (const a of b.openings.largeCompanyOnly) say(`  - ${a.text} (rests on ${a.basedOn.join(", ")})`);
    say("Risks (analysis):");
    for (const a of b.risks) say(`  - ${a.text} (rests on ${a.basedOn.join(", ")})`);
  }
}

async function run(runner: ResearchRunner, start: () => Promise<RunView>) {
  let view = await start();
  say(`Run ${view.runId}`);
  while (view.status === "waiting_review" && view.pending) view = await runner.resume(view.runId, await decide(view));
  if (view.error) say(`\nRun failed: ${view.error}`);
  if (view.report) printReport(view.report);
  const u = view.usage;
  say(`\nStatus: ${view.status}${view.saved ? " (saved)" : ""}${view.limitHit ? ` — ${view.limitHit}` : ""}`);
  say(
    `Usage: ${u.steps} steps (${u.failedSteps} failed), model cost $${u.costUsd.toFixed(4)}${u.costIncomplete ? " (at least)" : ""}, search credits ${u.credits}, ${(u.latencyMs / 1000).toFixed(0)} s active`,
  );
}

async function main() {
  const tracing = prepareTracing(getConfig());
  say(`LangSmith tracing: ${tracing ? `on (project "${getConfig().LANGSMITH_PROJECT}")` : "off (set LANGSMITH_API_KEY and LANGSMITH_TRACING=true in .env.local)"}`);
  const runner = new ResearchRunner();
  if (only !== "market") {
    say("\n######## Incumbent deep-dive: Cerence (CRNC), in-car voice AI");
    await run(runner, () => runner.start("deep_dive", { company: "Cerence (CRNC)", market: "In-car voice AI" }));
  }
  if (only !== "deep_dive") {
    say("\n######## Market for a product: AI meeting assistant in Germany");
    await run(runner, () => runner.start("market", { product: "AI meeting assistant", country: "Germany" }));
  }
  rl?.close();
  await awaitAllCallbacks(); // send the last trace steps before the script exits
}

main();
