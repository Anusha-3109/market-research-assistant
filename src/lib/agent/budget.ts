import type { Client } from "@libsql/client";

/**
 * Limits for one run. The counts come from the usage record, which is saved
 * per step, so they survive a pause for review or a server restart.
 */
export interface RunLimits {
  searches: number;
  pageReads: number;
  modelCalls: number;
  costUsd: number;
  /** Active time (sum of step durations), so waiting for a review does not count. */
  activeMs: number;
}

export const DEFAULT_LIMITS: RunLimits = {
  searches: 20,
  pageReads: 22,
  modelCalls: 40,
  costUsd: 0.3,
  activeMs: 5 * 60 * 1000,
};

export type LimitName = keyof RunLimits;

const LIMIT_TEXT: Record<LimitName, (limits: RunLimits) => string> = {
  searches: (l) => `the search limit (${l.searches} searches)`,
  pageReads: (l) => `the page-reading limit (${l.pageReads} pages)`,
  modelCalls: (l) => `the model-call limit (${l.modelCalls} calls)`,
  costUsd: (l) => `the cost limit ($${l.costUsd.toFixed(2)})`,
  activeMs: (l) => `the time limit (${Math.round(l.activeMs / 60000)} minutes)`,
};

export class LimitReachedError extends Error {
  constructor(
    public readonly limit: LimitName,
    limits: RunLimits,
  ) {
    super(`The run stopped at ${LIMIT_TEXT[limit](limits)}. What was found so far is kept.`);
    this.name = "LimitReachedError";
  }
}

export interface RunSpend {
  searches: number;
  pageReads: number;
  modelCalls: number;
  costUsd: number;
  activeMs: number;
}

/**
 * Free sources (SEC, Wikipedia) and cache hits do not count toward the search and page
 * limits, and neither do failed attempts: a page counts once, when it is read.
 */
const FREE_PROVIDER = `(provider IN ('sec_edgar', 'wikipedia') OR provider LIKE '%(cache)')`;

export class RunBudget {
  constructor(
    private readonly db: Client,
    private readonly runId: string,
    readonly limits: RunLimits = DEFAULT_LIMITS,
  ) {}

  async spend(): Promise<RunSpend> {
    const { rows } = await this.db.execute({
      sql: `SELECT
              SUM(CASE WHEN kind = 'search' AND status = 'ok' AND NOT ${FREE_PROVIDER} THEN 1 ELSE 0 END) AS searches,
              SUM(CASE WHEN kind = 'page_read' AND status = 'ok' AND NOT ${FREE_PROVIDER} THEN 1 ELSE 0 END) AS page_reads,
              SUM(CASE WHEN kind = 'model' THEN 1 ELSE 0 END) AS model_calls,
              SUM(CASE WHEN kind = 'model' THEN COALESCE(cost_usd, 0) ELSE 0 END) AS cost_usd,
              SUM(latency_ms) AS active_ms
            FROM usage_events WHERE run_id = ?`,
      args: [this.runId],
    });
    const r = rows[0] ?? {};
    return {
      searches: Number(r.searches ?? 0),
      pageReads: Number(r.page_reads ?? 0),
      modelCalls: Number(r.model_calls ?? 0),
      costUsd: Number(r.cost_usd ?? 0),
      activeMs: Number(r.active_ms ?? 0),
    };
  }

  /** Throws LimitReachedError if one more step of this kind would pass a limit. */
  async check(next: "search" | "page_read" | "model"): Promise<void> {
    const s = await this.spend();
    const l = this.limits;
    if (s.activeMs >= l.activeMs) throw new LimitReachedError("activeMs", l);
    if (s.costUsd >= l.costUsd) throw new LimitReachedError("costUsd", l);
    if (next === "search" && s.searches >= l.searches) throw new LimitReachedError("searches", l);
    if (next === "page_read" && s.pageReads >= l.pageReads) throw new LimitReachedError("pageReads", l);
    if (next === "model" && s.modelCalls >= l.modelCalls) throw new LimitReachedError("modelCalls", l);
  }
}
