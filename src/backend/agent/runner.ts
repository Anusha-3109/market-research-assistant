import { recordEvent } from "@/backend/events";
import { log } from "@/backend/log";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import type { Client } from "@libsql/client";
import { Command, type BaseCheckpointSaver } from "@langchain/langgraph";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { DEFAULT_LIMITS, requestStop, RunBudget, type RunLimits } from "@/backend/agent/budget";
import { runProgress, type Progress } from "@/backend/agent/progress";
import { buildFlow, StageLog, stageEntries, type FlowStatus, type RunFlow } from "@/backend/agent/flow";
import { BudgetedSources, type AgentDeps, type SaveDecision, type SaveRequest } from "@/backend/agent/common";
import { buildDeepDiveGraph, type DeepDiveReviewDecision, type DeepDiveReviewRequest } from "@/backend/agent/deep-dive";
import { buildMarketGraph, type MarketReviewDecision, type MarketReviewRequest } from "@/backend/agent/market";
import { inLanguage, OpenRouterCaller, type ModelCaller } from "@/backend/agent/model";
import type { Language } from "@/backend/i18n/languages";
import { DEFAULT_AGENT_MODEL, modelOfRun, type AgentModelId } from "@/backend/agent/models";
import { TESTED_GENERATION, type Generation } from "@/backend/agent/generation";
import { checkDeepDiveInput, checkMarketInput } from "@/backend/agent/validate-input";
import { getConfig, prepareTracing } from "@/backend/config";
import { getDatabase } from "@/backend/db";
import type { Report, ReportMode } from "@/backend/report/schema";
import { ReportStore, type RunStatus } from "@/backend/report/store";
import { createSourceTools } from "@/backend/sources";
import type { ToolName } from "@/backend/sources/switches";
import { describeError, UsageRecorder } from "@/backend/usage/recorder";
import type { RunTotals } from "@/backend/usage/types";

/**
 * Starts, pauses and resumes research runs. A run's progress is saved after
 * every step (LangGraph checkpoints in data/checkpoints.db), so a run that is
 * waiting for the user's review survives a restart and continues where it
 * stopped.
 */

export type PendingRequest = MarketReviewRequest | DeepDiveReviewRequest | SaveRequest;
export type Decision = MarketReviewDecision | DeepDiveReviewDecision | SaveDecision;

export interface RunView {
  runId: string;
  mode: ReportMode;
  status: RunStatus;
  /** The language model the run uses (the default for runs made before the choice existed). */
  model: string;
  /** Temperature and token limit the run uses. */
  generation: Generation;
  /** Tools turned off for this run (Settings, Admin). */
  disabledTools: ToolName[];
  /** What the run is waiting for, when status is "waiting_review". */
  pending: PendingRequest | null;
  report: Report | null;
  saved: boolean;
  limitHit: string | null;
  usage: RunTotals;
  error: string | null;
  /** Things the user should know about the input, e.g. a country the checks do not know. */
  warnings: string[];
}

export interface RunSummary {
  runId: string;
  mode: ReportMode;
  status: RunStatus;
  createdAt: string;
  title: string;
  saved: boolean;
}

export class RunNotFoundError extends Error {
  constructor(runId: string) {
    super(`Run ${runId} does not exist.`);
    this.name = "RunNotFoundError";
  }
}

/** The run is not in a state that allows this (e.g. resuming a run that is not paused). */
export class RunStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RunStateError";
  }
}

/**
 * Keeps a run's failure message, so it is still shown after a reload, and
 * records it as an event for the owner (Settings, Admin, Monitoring).
 */
async function recordError(db: Client, runId: string, message: string, event: "run.failed" | "run.interrupted" = "run.failed"): Promise<void> {
  await db.execute({
    sql: `INSERT INTO run_controls (run_id, stop_requested, error, updated_at) VALUES (?, 0, ?, ?)
          ON CONFLICT (run_id) DO UPDATE SET error = excluded.error, updated_at = excluded.updated_at`,
    args: [runId, message.slice(0, 500), new Date().toISOString()],
  });
  try {
    await recordEvent(db, { level: "error", event, message, detail: { runId } });
  } catch {
    // The run's own error is saved above; a missing event only leaves a gap in the Monitoring list.
  }
}

async function recordedError(db: Client, runId: string): Promise<string | null> {
  const { rows } = await db.execute({ sql: `SELECT error FROM run_controls WHERE run_id = ?`, args: [runId] });
  return rows[0]?.error ? String(rows[0].error) : null;
}

export type MarketInput = { product: string; country: string };
export type DeepDiveInput = { company: string; market: string };

let sharedSaver: BaseCheckpointSaver | undefined;
function defaultCheckpointer(): BaseCheckpointSaver {
  if (!sharedSaver) {
    mkdirSync("data", { recursive: true });
    sharedSaver = SqliteSaver.fromConnString("data/checkpoints.db");
  }
  return sharedSaver;
}

export interface RunnerOptions {
  checkpointer?: BaseCheckpointSaver;
  /** For tests: a database other than the app's. */
  db?: Client;
  limits?: RunLimits;
  /** For tests: replaces the real sources, model and clock. */
  makeDeps?: (runId: string, base: { store: ReportStore; recorder: UsageRecorder; budget: RunBudget }) => Promise<Partial<AgentDeps>>;
}

export class ResearchRunner {
  /** Runs being worked on in this server process, so a run is never advanced twice at once. */
  private readonly active = new Set<string>();

  constructor(private readonly options: RunnerOptions = {}) {}

  private async parts(runId: string) {
    if (!this.options.db) prepareTracing(getConfig()); // tests (own database) never send traces
    const db = this.options.db ?? (await getDatabase());
    const store = new ReportStore(db);
    const recorder = new UsageRecorder(db);
    const budget = new RunBudget(db, runId, this.options.limits ?? DEFAULT_LIMITS);
    const custom = (await this.options.makeDeps?.(runId, { store, recorder, budget })) ?? {};
    // Every step of a run uses the model, temperature, token limit and tool switches saved with it.
    const run = await store.getRun(runId);
    const model = modelOfRun(run?.model);
    const deps: AgentDeps = {
      runId,
      store,
      sources: custom.sources ?? new BudgetedSources(await createSourceTools(runId, getConfig(), run?.disabledTools ?? []), budget),
      // The report's own text in the run's language; quotes and search queries stay as they are (prompts.ts).
      model: inLanguage(custom.model ?? (new OpenRouterCaller(runId, recorder, budget, { ...getConfig(), OPENROUTER_MODEL: model }, run?.generation) as ModelCaller), run?.language ?? "en"),
      now: custom.now,
      language: run?.language ?? "en",
      budget: custom.budget ?? budget,
      stages: new StageLog(db, runId),
    };
    return { store, recorder, deps };
  }

  private graph(mode: ReportMode, deps: AgentDeps) {
    const saver = this.options.checkpointer ?? defaultCheckpointer();
    return mode === "market" ? buildMarketGraph(deps, saver) : buildDeepDiveGraph(deps, saver);
  }

  /**
   * Runs until the first pause (scripts and the evaluation). The model is saved with the
   * run like in the web app; without one, the configured model (OPENROUTER_MODEL) is used.
   */
  async start(mode: "market", input: MarketInput, model?: string): Promise<RunView>;
  async start(mode: "deep_dive", input: DeepDiveInput, model?: string): Promise<RunView>;
  async start(mode: ReportMode, input: MarketInput | DeepDiveInput, model: string = getConfig().OPENROUTER_MODEL): Promise<RunView> {
    // Checked before anything runs: an invalid input throws InputError with plain messages.
    const checked = mode === "market" ? checkMarketInput(input as MarketInput) : checkDeepDiveInput(input as DeepDiveInput);
    const runId = `run-${randomUUID()}`;
    const { store } = await this.parts(runId);
    await store.createRun(runId, mode, checked.value as Record<string, string>, null, model);
    return this.advance(runId, mode, { runId, input: checked.value });
  }

  /** Continues a paused run with the user's decision. */
  async resume(runId: string, decision: Decision): Promise<RunView> {
    const run = await (await this.parts(runId)).store.getRun(runId);
    if (!run) throw new RunNotFoundError(runId);
    if (run.status !== "waiting_review") throw new RunStateError(`This run is not waiting for a decision (it is ${run.status.replace("_", " ")}).`);
    return this.advance(runId, run.mode, new Command({ resume: decision }));
  }

  // ------------------------------------------------ for the web app

  /**
   * Starts a run and returns at once; the run works in the background until it
   * pauses for the user. The page follows it with view() and progress().
   */
  async startInBackground(
    mode: ReportMode,
    input: MarketInput | DeepDiveInput,
    userId: string | null = null,
    model: AgentModelId = DEFAULT_AGENT_MODEL,
    generation: Generation = TESTED_GENERATION,
    disabledTools: readonly ToolName[] = [],
    language: Language = "en",
  ): Promise<{ runId: string; warnings: string[] }> {
    const checked = mode === "market" ? checkMarketInput(input as MarketInput) : checkDeepDiveInput(input as DeepDiveInput);
    const runId = `run-${randomUUID()}`;
    const { store } = await this.parts(runId);
    await store.createRun(runId, mode, checked.value as Record<string, string>, userId, model, generation, disabledTools, language);
    this.inBackground(runId, () => this.advance(runId, mode, { runId, input: checked.value }));
    return { runId, warnings: checked.warnings };
  }

  /** Continues a paused run in the background with the user's decision. */
  async resumeInBackground(runId: string, decision: Decision): Promise<void> {
    const { store } = await this.parts(runId);
    const run = await store.getRun(runId);
    if (!run) throw new RunNotFoundError(runId);
    if (run.status !== "waiting_review" || this.active.has(runId)) {
      throw new RunStateError(`This run is not waiting for a decision (it is ${run.status.replace("_", " ")}).`);
    }
    await store.setRunStatus(runId, "running"); // so the next poll already shows it working
    this.inBackground(runId, () => this.advance(runId, run.mode, new Command({ resume: decision })));
  }

  /**
   * The Stop button. A working run ends after its current step and keeps what it
   * found (you are still asked before saving). A run paused for a decision ends now.
   */
  async stop(runId: string): Promise<void> {
    const { store } = await this.parts(runId);
    const db = this.options.db ?? (await getDatabase());
    const run = await store.getRun(runId);
    if (!run) throw new RunNotFoundError(runId);
    if (run.status === "running") {
      await requestStop(db, runId);
    } else if (run.status === "waiting_review") {
      const view = await this.view(runId);
      const decision: Decision = view.pending?.kind === "save" ? { save: false } : { action: "cancel" };
      await this.resumeInBackground(runId, decision);
    }
  }

  /** One account's runs, newest first, with their report titles. */
  async list(userId: string): Promise<RunSummary[]> {
    const db = this.options.db ?? (await getDatabase());
    const { rows } = await db.execute({
      sql: `SELECT r.id, r.mode, r.input_json, r.status, r.created_at, json_extract(p.report_json, '$.title') AS title
            FROM runs r LEFT JOIN reports p ON p.run_id = r.id WHERE r.user_id = ? ORDER BY r.created_at DESC LIMIT 100`,
      args: [userId],
    });
    return rows.map((row) => {
      const input = JSON.parse(String(row.input_json)) as Record<string, string>;
      return {
        runId: String(row.id),
        mode: row.mode as ReportMode,
        status: row.status as RunStatus,
        createdAt: String(row.created_at),
        title: row.title ? String(row.title) : row.mode === "market" ? `${input.product} in ${input.country}` : `${input.company}, ${input.market}`,
        saved: row.title !== null && row.title !== undefined,
      };
    });
  }

  /** What a run has done so far, in plain words. */
  async progress(runId: string): Promise<Progress> {
    return runProgress(this.options.db ?? (await getDatabase()), runId);
  }

  /** The run's steps with their tool calls, time and cost; null for runs from before steps were noted. */
  async flow(runId: string, mode: ReportMode, status: FlowStatus): Promise<RunFlow | null> {
    const db = this.options.db ?? (await getDatabase());
    const [entries, events] = await Promise.all([stageEntries(db, runId), new UsageRecorder(db).listRun(runId)]);
    return buildFlow(mode, status, entries, events);
  }

  private inBackground(runId: string, work: () => Promise<RunView>): void {
    this.active.add(runId); // at once, so a second click cannot start it twice
    work()
      .catch(async (error) => {
        // advance() records failures itself; this only catches errors around it.
        const db = this.options.db ?? (await getDatabase());
        await recordError(db, runId, error instanceof Error ? error.message : String(error));
      })
      .finally(() => this.active.delete(runId));
  }

  /** True while this process is working on the run. */
  isActive(runId: string): boolean {
    return this.active.has(runId);
  }

  /** The current state of a run, without changing it. */
  async view(runId: string): Promise<RunView> {
    const { store, recorder, deps } = await this.parts(runId);
    const run = await store.getRun(runId);
    if (!run) throw new RunNotFoundError(runId);
    const db = this.options.db ?? (await getDatabase());
    if (run.status === "running" && !this.active.has(runId)) {
      // Nobody in this server process is working on it: the server stopped while it ran.
      await store.setRunStatus(runId, "failed");
      await recordError(db, runId, "The app was restarted while this run was working. Start the research again.", "run.interrupted");
      run.status = "failed";
    }
    const graph = this.graph(run.mode, deps);
    const snapshot = await graph.getState({ configurable: { thread_id: runId } });
    const values = (snapshot.values ?? {}) as { draft?: Report | null; saved?: boolean; limitHit?: string | null };
    const pending = (snapshot.tasks ?? []).flatMap((t) => t.interrupts ?? []).map((i) => i.value as PendingRequest)[0] ?? null;
    if (run.status === "waiting_review" && !pending && !this.active.has(runId)) {
      // Its saved progress is gone (e.g. it ran with a temporary store): it cannot be continued.
      await store.setRunStatus(runId, "failed");
      await recordError(db, runId, "This run's saved progress is missing, so it cannot be continued. Start the research again.");
      run.status = "failed";
    }
    // A saved report lives in the database; the step-by-step progress may be gone (e.g. the
    // server instance was replaced), so a finished run shows its report from the database.
    const stored = !values.draft || run.status === "done" ? await store.loadReport(runId) : null;
    return {
      runId,
      mode: run.mode,
      status: run.status,
      model: modelOfRun(run.model),
      generation: run.generation,
      disabledTools: run.disabledTools,
      pending,
      report: stored ?? values.draft ?? null,
      saved: (values.saved ?? false) || stored !== null,
      limitHit: values.limitHit ?? null,
      usage: await recorder.totals(runId),
      error: run.status === "failed" ? await recordedError(db, runId) : null,
      warnings: inputWarnings(run.mode, run.input),
    };
  }

  private async advance(runId: string, mode: ReportMode, input: unknown): Promise<RunView> {
    this.active.add(runId);
    try {
      return await this.advanceOnce(runId, mode, input);
    } finally {
      this.active.delete(runId);
    }
  }

  private async advanceOnce(runId: string, mode: ReportMode, input: unknown): Promise<RunView> {
    const { store, deps } = await this.parts(runId);
    await store.setRunStatus(runId, "running");
    const graph = this.graph(mode, deps);
    try {
      await graph.invoke(input as never, {
        configurable: { thread_id: runId },
        recursionLimit: 60,
        // Shown in LangSmith when tracing is on: one trace per start or resume of a run.
        runName: `${mode === "market" ? "market_for_a_product" : "incumbent_deep_dive"}`,
        tags: [mode],
        metadata: { runId, mode },
      });
    } catch (error) {
      const message = friendlyError(error);
      await store.setRunStatus(runId, "failed");
      await recordError(this.options.db ?? (await getDatabase()), runId, message);
      this.active.delete(runId);
      return { ...(await this.view(runId)), status: "failed", error: message };
    }
    const snapshot = await graph.getState({ configurable: { thread_id: runId } });
    const waiting = (snapshot.tasks ?? []).some((t) => (t.interrupts ?? []).length > 0);
    const values = snapshot.values as { saved?: boolean; cancelled?: boolean };
    const status = waiting ? "waiting_review" : values.saved ? "done" : "stopped";
    await store.setRunStatus(runId, status);
    log("info", `run.${status}`, `Run ${status === "waiting_review" ? "paused for review" : status}`, { runId, mode });
    this.active.delete(runId);
    return this.view(runId);
  }
}

/** The warnings for a run's (already checked) input, worked out again when the run is shown. */
function inputWarnings(mode: ReportMode, input: Record<string, string>): string[] {
  try {
    return mode === "market" ? checkMarketInput(input).warnings : checkDeepDiveInput(input).warnings;
  } catch {
    return [];
  }
}

/** A failure as one plain sentence for the user: no raw data, no stack, no keys. */
export function friendlyError(error: unknown): string {
  if (error instanceof Error && (error.name === "ZodError" || /^\s*\[\s*\{/.test(error.message))) {
    return "The model gave an answer in an unexpected shape. Please start the research again.";
  }
  if (error instanceof Error && error.name === "AllProvidersFailedError") return error.message;
  const text = describeError(error).replace(/^[A-Za-z]*Error: /, "");
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}
