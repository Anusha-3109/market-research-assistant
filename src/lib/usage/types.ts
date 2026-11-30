export type UsageKind = "model" | "search" | "page_read";
export type CostSource = "reported" | "estimated" | "unknown";

/** One row per step: a model call, a search, or a page read. */
export interface UsageEvent {
  id: string;
  runId: string;
  step: string;
  kind: UsageKind;
  provider: string;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  /** Credits charged by a search or page-reading service (e.g. Firecrawl). */
  credits: number | null;
  costUsd: number | null;
  costSource: CostSource;
  latencyMs: number;
  status: "ok" | "error";
  error: string | null;
  createdAt: string;
}

/** What a step reports about its own usage; the recorder adds the rest. */
export interface MeasuredUsage {
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  credits?: number | null;
  costUsd?: number | null;
  costSource?: CostSource;
}

export interface RunTotals {
  runId: string;
  steps: number;
  failedSteps: number;
  inputTokens: number;
  outputTokens: number;
  credits: number;
  costUsd: number;
  /** True when at least one step's cost is unknown, so the total is a minimum. */
  costIncomplete: boolean;
  latencyMs: number;
}
