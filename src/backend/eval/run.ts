import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { MemorySaver } from "@langchain/langgraph";
import type { Client } from "@libsql/client";
import { askReport, type AskAnswer } from "@/backend/agent/ask";
import { DEFAULT_LIMITS, RunBudget } from "@/backend/agent/budget";
import { BudgetedSources, type Sources } from "@/backend/agent/common";
import { projectText } from "@/backend/agent/eu-funding";
import { OpenRouterCaller } from "@/backend/agent/model";
import { ResearchRunner, type Decision, type RunView } from "@/backend/agent/runner";
import { getConfig } from "@/backend/config";
import { getDatabase } from "@/backend/db";
import { evalCaseSchema, type EvalCase } from "@/backend/eval/cases";
import { JUDGE_MODELS, judgeFigures, type FigureJudgement } from "@/backend/eval/judge";
import { scoreAnswers, scoreDeepDive, scoreEuFunding, scoreIntegrity, scoreMarket, type EuFundingScore, type AskScore, type DeepDiveScore, type Integrity, type MarketScore } from "@/backend/eval/score";
import type { Report } from "@/backend/report/schema";
import { createSourceTools } from "@/backend/sources";
import { offersText } from "@/backend/sources/free";
import type { FilingRef } from "@/backend/sources/sec";
import { UsageRecorder } from "@/backend/usage/recorder";
import type { RunTotals } from "@/backend/usage/types";

/**
 * Runs evaluation cases for real: the workflow with real sources and the real
 * model, every pause approved (as a user who accepts everything would), then
 * the case's questions asked, then the report scored against its key.
 */

export const CASES_DIR = path.join(process.cwd(), "eval", "cases");

/** Thrown when an evaluation run used another model than the one being evaluated. */
export class WrongModelError extends Error {}

/** Every recorded model call of these runs used the expected model; otherwise WrongModelError names the others. */
export async function checkModelsUsed(db: Client, runIds: string[], expected: string): Promise<void> {
  const marks = runIds.map(() => "?").join(", ");
  const { rows } = await db.execute({
    sql: `SELECT DISTINCT model FROM usage_events WHERE kind = 'model' AND run_id IN (${marks})`,
    args: runIds,
  });
  const others = rows.map((r) => String(r.model)).filter((m) => m !== expected);
  if (others.length) throw new WrongModelError(`This round evaluates ${expected}, but the run used ${others.join(", ")}. The round was stopped so its results are not saved under the wrong model.`);
}

export function loadCases(dir = CASES_DIR): EvalCase[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => {
      const parsed = evalCaseSchema.safeParse(JSON.parse(readFileSync(path.join(dir, f), "utf8")));
      if (!parsed.success) throw new Error(`${f}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      return parsed.data;
    });
}

/** Keeps the text of every page, filing and search result the run read, so quotes can be checked again afterwards. */
export class RecordingSources implements Sources {
  readonly texts = new Map<string, string>();

  constructor(private readonly inner: Sources) {}

  private keep(url: string, text: string) {
    const before = this.texts.get(url);
    this.texts.set(url, before ? `${before}\n${text}` : text);
  }

  async search(query: string, opts: { kind: "web" | "news"; limit?: number; country?: string }) {
    const result = await this.inner.search(query, opts);
    for (const r of result.value) this.keep(r.url, `${r.title}\n${r.snippet}`);
    return result;
  }
  async readPage(url: string, opts?: { preferDirect?: boolean }) {
    const result = await this.inner.readPage(url, opts);
    const page = `${result.value.title}\n${result.value.text}`;
    this.keep(url, page);
    if (result.value.finalUrl !== url) this.keep(result.value.finalUrl, page);
    return result;
  }
  async pageLinks(url: string) {
    if (!this.inner.pageLinks) throw new Error("page links are not available");
    return this.inner.pageLinks(url);
  }
  async pageOffers(url: string) {
    if (!this.inner.pageOffers) throw new Error("page price data is not available");
    const result = await this.inner.pageOffers(url);
    // The workflow adds these lines to the page's text; quotes from them are checked against it.
    this.keep(url, offersText(result.value));
    return result;
  }
  async secDocument(url: string) {
    const result = await this.inner.secDocument(url);
    this.keep(url, `${result.value.title}\n${result.value.text}`);
    return result;
  }
  secCompany(ticker: string) {
    return this.inner.secCompany(ticker);
  }
  secFilings(cik: string, forms?: string[], limit?: number) {
    return this.inner.secFilings(cik, forms, limit);
  }
  secPressReleases(filing: FilingRef) {
    return this.inner.secPressReleases(filing);
  }
  secRevenue(cik: string) {
    return this.inner.secRevenue(cik);
  }
  async cordisProjectsOf(legalName: string, limit?: number) {
    if (!this.inner.cordisProjectsOf) throw new Error("EU project search is not available");
    return this.inner.cordisProjectsOf(legalName, limit);
  }
  /** Kept as the same text the workflow quotes from, so EU funding quotes are checked again too. */
  async cordisProject(id: string) {
    if (!this.inner.cordisProject) throw new Error("EU projects are not available");
    const result = await this.inner.cordisProject(id);
    this.keep(result.value.url, projectText(result.value));
    return result;
  }
  secSearchFilings(phrase: string, forms: string[], since: string) {
    if (!this.inner.secSearchFilings) throw new Error("filing search is not available");
    return this.inner.secSearchFilings(phrase, forms, since);
  }
  async secSection(url: string, heading: string) {
    if (!this.inner.secSection) throw new Error("filing sections are not available");
    const result = await this.inner.secSection(url, heading);
    if (result.value) this.keep(url, `${result.value.title}\n${result.value.text}`);
    return result;
  }
}

export interface CaseRun {
  caseId: string;
  keyStatus: EvalCase["keyStatus"];
  runId: string;
  startedAt: string;
  status: RunView["status"];
  error: string | null;
  limitHit: string | null;
  seconds: number;
  usage: RunTotals & { searches: number; pages: number };
  report: Report | null;
  answers: AskAnswer[];
  scores: {
    integrity: Integrity | null;
    market: MarketScore | null;
    deepDive: DeepDiveScore | null;
    ask: AskScore | null;
    /** Market figures judged for relevance by a second model (market reports only). */
    figures?: FigureJudgement | null;
    /** EU funding against the case's key (only cases with one). */
    euFunding?: EuFundingScore | null;
  };
}

/** Judges a market report's figures with the three-judge panel; each judge's cost is recorded under "judge:<runId>". */
export async function judgeRun(report: Report | null): Promise<FigureJudgement | null> {
  if (!report || report.mode !== "market") return null;
  const db = await getDatabase();
  const id = `judge:${report.runId}`;
  const recorder = new UsageRecorder(db);
  const budget = new RunBudget(db, id, { ...DEFAULT_LIMITS, modelCalls: 3 * JUDGE_MODELS.length, costUsd: 0.1 });
  const judges = JUDGE_MODELS.map((name) => ({ name, model: new OpenRouterCaller(id, recorder, budget, { ...getConfig(), OPENROUTER_MODEL: name }) }));
  return judgeFigures(report, judges);
}

/** Approves every pause, like a user who accepts all suggestions and saves. */
function approveAll(view: RunView): Decision {
  return view.pending?.kind === "save" ? { save: true } : { action: "approve" };
}

async function countCalls(db: Client, runId: string) {
  const { rows } = await db.execute({
    sql: `SELECT SUM(kind = 'search') AS searches, SUM(kind = 'page_read') AS pages FROM usage_events WHERE run_id = ? AND status = 'ok'`,
    args: [runId],
  });
  return { searches: Number(rows[0]?.searches ?? 0), pages: Number(rows[0]?.pages ?? 0) };
}

/** Scores a finished report (also used again later, after a key is corrected). */
export function scoreRun(c: EvalCase, report: Report | null, answers: AskAnswer[], texts: Map<string, string>): CaseRun["scores"] {
  if (!report) return { integrity: null, market: null, deepDive: null, ask: null, euFunding: null };
  return {
    integrity: scoreIntegrity(report, texts),
    market: c.mode === "market" && report.mode === "market" ? scoreMarket(report, c.key) : null,
    deepDive: c.mode === "deep_dive" && report.mode === "deep_dive" ? scoreDeepDive(report, c.key) : null,
    ask: c.questions.length ? scoreAnswers(c.questions, answers, report) : null,
    euFunding: c.euFunding ? scoreEuFunding(report, c.euFunding) : null,
  };
}

export async function runCase(c: EvalCase, log: (line: string) => void = () => undefined): Promise<{ run: CaseRun; texts: Map<string, string> }> {
  const recordings = new Map<string, RecordingSources>();
  const runner = new ResearchRunner({
    checkpointer: new MemorySaver(),
    makeDeps: async (runId, { budget }) => {
      if (!recordings.has(runId)) recordings.set(runId, new RecordingSources(await createSourceTools(runId)));
      return { sources: new BudgetedSources(recordings.get(runId)!, budget) };
    },
  });
  const started = Date.now();
  const startedAt = new Date(started).toISOString();
  // The model being evaluated is saved with the run (like a user's choice), and checked afterwards.
  const evaluated = getConfig().OPENROUTER_MODEL;
  let view = c.mode === "market" ? await runner.start("market", c.input, evaluated) : await runner.start("deep_dive", c.input, evaluated);
  log(`  run ${view.runId}`);
  while (view.status === "waiting_review" && view.pending) {
    log(`  pause: ${view.pending.kind}, approved`);
    view = await runner.resume(view.runId, approveAll(view));
  }
  const seconds = Math.round((Date.now() - started) / 1000);
  const db = await getDatabase();

  const answers: AskAnswer[] = [];
  if (view.report && c.questions.length) {
    const askId = `ask:${view.runId}`;
    const model = new OpenRouterCaller(askId, new UsageRecorder(db), new RunBudget(db, askId, { ...DEFAULT_LIMITS, modelCalls: 30, costUsd: 0.1 }), getConfig());
    for (const q of c.questions) {
      answers.push(await askReport(view.report, q.question, model));
      log(`  asked: ${q.question}`);
    }
  }

  // A round must measure the model it is named after: stop if any call of the run or its questions used another.
  await checkModelsUsed(db, [view.runId, `ask:${view.runId}`], evaluated);

  const texts = recordings.get(view.runId)?.texts ?? new Map<string, string>();
  const run: CaseRun = {
    caseId: c.id,
    keyStatus: c.keyStatus,
    runId: view.runId,
    startedAt,
    status: view.status,
    error: view.error,
    limitHit: view.limitHit,
    seconds,
    usage: { ...view.usage, ...(await countCalls(db, view.runId)) },
    report: view.report,
    answers,
    scores: { ...scoreRun(c, view.report, answers, texts), figures: await judgeRun(view.report).catch(() => null) },
  };
  return { run, texts };
}
