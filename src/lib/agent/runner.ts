import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import type { Client } from "@libsql/client";
import { Command, type BaseCheckpointSaver } from "@langchain/langgraph";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { DEFAULT_LIMITS, RunBudget, type RunLimits } from "@/lib/agent/budget";
import { BudgetedSources, type AgentDeps, type SaveDecision, type SaveRequest } from "@/lib/agent/common";
import { buildDeepDiveGraph, type DeepDiveReviewDecision, type DeepDiveReviewRequest } from "@/lib/agent/deep-dive";
import { buildMarketGraph, type MarketReviewDecision, type MarketReviewRequest } from "@/lib/agent/market";
import { OpenRouterCaller, type ModelCaller } from "@/lib/agent/model";
import { checkDeepDiveInput, checkMarketInput } from "@/lib/agent/validate-input";
import { getConfig, prepareTracing } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import type { Report, ReportMode } from "@/lib/report/schema";
import { ReportStore, type RunStatus } from "@/lib/report/store";
import { createSourceTools } from "@/lib/sources";
import { UsageRecorder } from "@/lib/usage/recorder";
import type { RunTotals } from "@/lib/usage/types";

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
  constructor(private readonly options: RunnerOptions = {}) {}

  private async parts(runId: string) {
    if (!this.options.db) prepareTracing(getConfig()); // tests (own database) never send traces
    const db = this.options.db ?? (await getDatabase());
    const store = new ReportStore(db);
    const recorder = new UsageRecorder(db);
    const budget = new RunBudget(db, runId, this.options.limits ?? DEFAULT_LIMITS);
    const custom = (await this.options.makeDeps?.(runId, { store, recorder, budget })) ?? {};
    const deps: AgentDeps = {
      runId,
      store,
      sources: custom.sources ?? new BudgetedSources(await createSourceTools(runId), budget),
      model: custom.model ?? (new OpenRouterCaller(runId, recorder, budget, getConfig()) as ModelCaller),
      now: custom.now,
    };
    return { store, recorder, deps };
  }

  private graph(mode: ReportMode, deps: AgentDeps) {
    const saver = this.options.checkpointer ?? defaultCheckpointer();
    return mode === "market" ? buildMarketGraph(deps, saver) : buildDeepDiveGraph(deps, saver);
  }

  async start(mode: "market", input: MarketInput): Promise<RunView>;
  async start(mode: "deep_dive", input: DeepDiveInput): Promise<RunView>;
  async start(mode: ReportMode, input: MarketInput | DeepDiveInput): Promise<RunView> {
    // Checked before anything runs: an invalid input throws InputError with plain messages.
    const checked = mode === "market" ? checkMarketInput(input as MarketInput) : checkDeepDiveInput(input as DeepDiveInput);
    const runId = `run-${randomUUID()}`;
    const { store } = await this.parts(runId);
    await store.createRun(runId, mode, checked.value as Record<string, string>);
    return this.advance(runId, mode, { runId, input: checked.value });
  }

  /** Continues a paused run with the user's decision. */
  async resume(runId: string, decision: Decision): Promise<RunView> {
    const run = await (await this.parts(runId)).store.getRun(runId);
    if (!run) throw new Error(`Run ${runId} does not exist.`);
    if (run.status !== "waiting_review") throw new Error(`Run ${runId} is not waiting for a decision (status: ${run.status}).`);
    return this.advance(runId, run.mode, new Command({ resume: decision }));
  }

  /** The current state of a run, without changing it. */
  async view(runId: string): Promise<RunView> {
    const { store, recorder, deps } = await this.parts(runId);
    const run = await store.getRun(runId);
    if (!run) throw new Error(`Run ${runId} does not exist.`);
    const graph = this.graph(run.mode, deps);
    const snapshot = await graph.getState({ configurable: { thread_id: runId } });
    const values = (snapshot.values ?? {}) as { draft?: Report | null; saved?: boolean; limitHit?: string | null };
    const pending = (snapshot.tasks ?? []).flatMap((t) => t.interrupts ?? []).map((i) => i.value as PendingRequest)[0] ?? null;
    return {
      runId,
      mode: run.mode,
      status: run.status,
      pending,
      report: values.draft ?? null,
      saved: values.saved ?? false,
      limitHit: values.limitHit ?? null,
      usage: await recorder.totals(runId),
      error: null,
      warnings: inputWarnings(run.mode, run.input),
    };
  }

  private async advance(runId: string, mode: ReportMode, input: unknown): Promise<RunView> {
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
      await store.setRunStatus(runId, "failed");
      const view = await this.view(runId);
      return { ...view, status: "failed", error: error instanceof Error ? error.message : String(error) };
    }
    const snapshot = await graph.getState({ configurable: { thread_id: runId } });
    const waiting = (snapshot.tasks ?? []).some((t) => (t.interrupts ?? []).length > 0);
    const values = snapshot.values as { saved?: boolean; cancelled?: boolean };
    await store.setRunStatus(runId, waiting ? "waiting_review" : values.saved ? "done" : "stopped");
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
