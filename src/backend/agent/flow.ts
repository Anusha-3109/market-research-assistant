import type { Client } from "@libsql/client";
import type { ReportMode } from "@/backend/report/schema";
import type { UsageEvent, UsageKind } from "@/backend/usage/types";

/**
 * A run's steps as a flow for the run page: each workflow step with the tool
 * calls made while it ran, its time and its model cost. Worked out from the
 * usage record and from when each step started (`run_stages`).
 */

/** The steps of each workflow in order. Adding companies (deep-dive) is shown only when it ran. */
export const FLOW_STAGES: Record<ReportMode, string[]> = {
  market: ["plan", "find_candidates", "verify", "review", "read_prices", "market_research", "eu_funding", "write", "finalize", "save"],
  deep_dive: ["resolve_company", "read_revenue", "find_relationships", "review", "add_companies", "eu_funding", "write_openings", "finalize", "save"],
};
const OPTIONAL_STAGES = new Set(["add_companies"]);
/** Steps where the run waits for you: no time or cost is shown for them. */
export const YOUR_STAGES = new Set(["review", "save"]);
/** Usage rows of a run that are not part of making it (pictures and logos loaded while you look at the run). */
const NOT_PART_OF_RUN = new Set(["link_preview", "competitor_logo"]);

export type FlowTool = "model" | "search" | "news" | "sec" | "cordis" | "pages";
const TOOL_ORDER: FlowTool[] = ["model", "search", "news", "sec", "cordis", "pages"];

export type StageState = "done" | "now" | "waiting" | "stopped" | "failed" | "next";

export interface FlowStage {
  stage: string;
  state: StageState;
  /** Time spent in the step so far, for the parts that ended. */
  durationMs: number;
  /** When the part still going started (the page adds the time since). */
  openSince: string | null;
  /** How often the step started (the competitor check runs again when you add companies). */
  runs: number;
  costUsd: number;
  /** A model call's cost was not known, so the cost is at least this. */
  costIncomplete: boolean;
  tools: { tool: FlowTool; calls: number }[];
  failed: number;
}

export interface RunFlow {
  stages: FlowStage[];
}

export interface StageEntry {
  stage: string;
  startedAt: string;
}

export type FlowStatus = "running" | "waiting_review" | "stopped" | "done" | "failed";

export function toolOf(e: Pick<UsageEvent, "step" | "kind">): FlowTool {
  if (e.kind === "model") return "model";
  if (e.step.startsWith("SEC_")) return "sec";
  if (e.step.startsWith("CORDIS_")) return "cordis";
  if (e.step === "news_search") return "news";
  return e.kind === ("page_read" satisfies UsageKind) ? "pages" : "search";
}

/** When a call started: rows are saved when the call ends. */
function startOf(e: UsageEvent): number {
  return Date.parse(e.createdAt) - e.latencyMs;
}

/**
 * The flow of one run. Each call belongs to the step that started last before
 * the call started (steps run one after another). Without any noted step (runs
 * from before steps were noted) there is no flow.
 */
export function buildFlow(mode: ReportMode, status: FlowStatus, entries: StageEntry[], events: UsageEvent[]): RunFlow | null {
  const known = new Set(FLOW_STAGES[mode]);
  const noted = entries
    .filter((e) => known.has(e.stage) && Number.isFinite(Date.parse(e.startedAt)))
    .map((e) => ({ stage: e.stage, at: Date.parse(e.startedAt) }))
    .sort((a, b) => a.at - b.at);
  if (noted.length === 0) return null;

  const calls = events.filter((e) => !NOT_PART_OF_RUN.has(e.step)).sort((a, b) => startOf(a) - startOf(b));
  const byStage = new Map<string, FlowStage>();
  const stageOf = (name: string): FlowStage => {
    let s = byStage.get(name);
    if (!s) {
      s = { stage: name, state: "done", durationMs: 0, openSince: null, runs: 0, costUsd: 0, costIncomplete: false, tools: [], failed: 0 };
      byStage.set(name, s);
    }
    return s;
  };

  // A step that continues after a pause is noted again: count it once, the pause stays in its time.
  const parts = noted.filter((n, i) => i === 0 || noted[i - 1].stage !== n.stage || !YOUR_STAGES.has(n.stage));
  for (const n of noted) stageOf(n.stage);
  for (const part of parts) stageOf(part.stage).runs += 1;

  for (const e of calls) {
    const at = startOf(e);
    let owner = noted[0];
    for (const n of noted) if (n.at <= at) owner = n;
    const s = stageOf(owner.stage);
    const tool = toolOf(e);
    const entry = s.tools.find((t) => t.tool === tool);
    if (entry) entry.calls += 1;
    else s.tools.push({ tool, calls: 1 });
    if (e.status === "error") s.failed += 1;
    if (e.kind === "model") {
      if (e.costUsd == null) {
        if (e.status === "ok") s.costIncomplete = true;
      } else {
        s.costUsd += e.costUsd;
      }
    }
  }
  for (const s of byStage.values()) s.tools.sort((a, b) => TOOL_ORDER.indexOf(a.tool) - TOOL_ORDER.indexOf(b.tool));

  // Time: from each start to the next step's start. The last one is open while the run works or waits.
  const lastEnd = calls.reduce((max, e) => Math.max(max, Date.parse(e.createdAt)), 0);
  const open = status === "running" || status === "waiting_review";
  for (const [i, n] of noted.entries()) {
    const next = noted[i + 1];
    const s = stageOf(n.stage);
    if (next) s.durationMs += next.at - n.at;
    else if (open) s.openSince = new Date(n.at).toISOString();
    else s.durationMs += Math.max(0, lastEnd - n.at);
  }

  const order = new Map(FLOW_STAGES[mode].map((name, i) => [name, i]));
  const seen = [...byStage.values()];
  const last = noted[noted.length - 1].stage;
  for (const s of seen) {
    if (s.stage !== last) continue;
    s.state = status === "running" ? "now" : status === "waiting_review" ? "waiting" : status === "stopped" ? "stopped" : status === "failed" ? "failed" : "done";
  }
  const stages = seen.sort((a, b) => noted.findIndex((n) => n.stage === a.stage) - noted.findIndex((n) => n.stage === b.stage));
  if (open) {
    const lastIndex = order.get(last) ?? 0;
    for (const name of FLOW_STAGES[mode]) {
      if (byStage.has(name) || OPTIONAL_STAGES.has(name) || (order.get(name) ?? 0) < lastIndex) continue;
      stages.push({ stage: name, state: "next", durationMs: 0, openSince: null, runs: 0, costUsd: 0, costIncomplete: false, tools: [], failed: 0 });
    }
  }
  return { stages };
}

/** Notes when each step of one run starts. */
export class StageLog {
  constructor(
    private readonly db: Client,
    private readonly runId: string,
    private readonly now: () => number = Date.now,
  ) {}

  async enter(stage: string): Promise<void> {
    await this.db.execute({
      sql: `INSERT INTO run_stages (run_id, stage, started_at) VALUES (?, ?, ?)`,
      args: [this.runId, stage, new Date(this.now()).toISOString()],
    });
  }
}

export async function stageEntries(db: Client, runId: string): Promise<StageEntry[]> {
  const { rows } = await db.execute({
    sql: `SELECT stage, started_at FROM run_stages WHERE run_id = ? ORDER BY started_at, rowid`,
    args: [runId],
  });
  return rows.map((r) => ({ stage: String(r.stage), startedAt: String(r.started_at) }));
}
