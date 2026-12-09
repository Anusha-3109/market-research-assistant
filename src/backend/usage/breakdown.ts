import { summarise } from "@/backend/usage/recorder";
import type { RunTotals, UsageDetail, UsageEvent, UsageKind } from "@/backend/usage/types";

/**
 * A run's usage for the Usage panel on the run page: totals, cost by step,
 * tool calls by provider, a timeline and every call. Worked out from the
 * usage record (one row per call), research and Ask together.
 */

/** The step Ask's answers are recorded under (their rows use the run ID "ask:<run ID>"). */
export const ASK_STEP = "ask_report";

/** A pause longer than this (waiting for your review, a question asked later) is drawn as a short gap. */
export const PAUSE_MS = 20_000;
/** How long a pause looks on the timeline. */
const PAUSE_WIDTH_MS = 2_000;

/** "missing": a page that does not exist (404 or 410), which is an answer, not a failure. */
export type CallStatus = "ok" | "error" | "missing";

/** Saved errors of page reads that found no page (for rows saved before the "missing" flag). */
const MISSING_TEXT = /(HTTP (404|410)|404 page not found)$|\(not found\)/;

/** Whether a recorded call is ok, failed, or found that the page does not exist. */
export function callStatus(e: Pick<UsageEvent, "status" | "kind" | "error" | "detail">): CallStatus {
  if (e.status === "ok") return "ok";
  if (e.detail?.missing) return "missing";
  if (e.detail?.missing === undefined && e.kind === "page_read" && MISSING_TEXT.test(e.error ?? "")) return "missing";
  return "error";
}

export interface CallView {
  id: string;
  step: string;
  kind: UsageKind;
  /** The provider without " (cache)": firecrawl, tavily, …, or openrouter for model calls. */
  provider: string;
  fromCache: boolean;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  credits: number | null;
  costUsd: number | null;
  latencyMs: number;
  status: CallStatus;
  error: string | null;
  detail: UsageDetail | null;
  createdAt: string;
}

export interface StepUsage {
  step: string;
  calls: number;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  credits: number;
}

export interface ProviderUsage {
  provider: string;
  /** The model for model calls (several models can appear when Ask used another one). */
  model: string | null;
  kind: UsageKind;
  ok: number;
  failed: number;
  /** Pages that do not exist (404 or 410). */
  missing: number;
  cached: number;
  credits: number;
  costUsd: number;
}

export interface TimelineItem {
  id: string;
  kind: UsageKind;
  status: CallStatus;
  /** Start and width as shares of the timeline (0 to 1). */
  x: number;
  w: number;
}

export interface Timeline {
  /** Time the run was working, pauses left out. */
  activeMs: number;
  items: TimelineItem[];
  /** Where a pause was left out, as a share of the timeline. */
  pauses: number[];
}

export interface UsageBreakdown {
  totals: RunTotals;
  /** Calls that failed, and page reads that found the page does not exist. */
  counts: { failed: number; missing: number };
  /** Steps by model cost, then by number of calls. */
  byStep: StepUsage[];
  /** Search and page tools first, then the model, each by number of calls. */
  byProvider: ProviderUsage[];
  timeline: Timeline;
  calls: CallView[];
}

const startOf = (e: UsageEvent) => Date.parse(e.createdAt) - e.latencyMs;

export function usageBreakdown(runId: string, events: UsageEvent[]): UsageBreakdown {
  const sorted = [...events].sort((a, b) => startOf(a) - startOf(b) || a.createdAt.localeCompare(b.createdAt));
  const calls: CallView[] = sorted.map((e) => ({
    id: e.id,
    step: e.runId.startsWith("ask:") ? ASK_STEP : e.step,
    kind: e.kind,
    provider: e.provider.replace(/ \(cache\)$/, ""),
    fromCache: e.provider.endsWith(" (cache)"),
    model: e.model,
    inputTokens: e.inputTokens,
    outputTokens: e.outputTokens,
    credits: e.credits,
    costUsd: e.costUsd,
    latencyMs: e.latencyMs,
    status: callStatus(e),
    error: e.error,
    detail: e.detail ?? null,
    createdAt: e.createdAt,
  }));

  const steps = new Map<string, StepUsage>();
  for (const c of calls) {
    const s = steps.get(c.step) ?? { step: c.step, calls: 0, costUsd: 0, inputTokens: 0, outputTokens: 0, credits: 0 };
    s.calls++;
    s.costUsd += c.costUsd ?? 0;
    s.inputTokens += c.inputTokens ?? 0;
    s.outputTokens += c.outputTokens ?? 0;
    s.credits += c.credits ?? 0;
    steps.set(c.step, s);
  }

  const providers = new Map<string, ProviderUsage>();
  for (const c of calls) {
    const model = c.kind === "model" ? c.model : null;
    const key = `${c.provider}|${model ?? ""}`;
    const p = providers.get(key) ?? { provider: c.provider, model, kind: c.kind, ok: 0, failed: 0, missing: 0, cached: 0, credits: 0, costUsd: 0 };
    if (c.status === "error") p.failed++;
    else if (c.status === "missing") p.missing++;
    else p.ok++;
    if (c.fromCache) p.cached++;
    p.credits += c.credits ?? 0;
    p.costUsd += c.costUsd ?? 0;
    providers.set(key, p);
  }
  const total = (p: ProviderUsage) => p.ok + p.failed + p.missing;

  return {
    totals: summarise(runId, events),
    counts: { failed: calls.filter((c) => c.status === "error").length, missing: calls.filter((c) => c.status === "missing").length },
    byStep: [...steps.values()].sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls),
    byProvider: [...providers.values()].sort((a, b) => Number(a.kind === "model") - Number(b.kind === "model") || total(b) - total(a)),
    timeline: timeline(sorted),
    calls,
  };
}

/** Places each call on a line from the first call to the last, with long pauses shortened. */
export function timeline(sorted: UsageEvent[]): Timeline {
  if (sorted.length === 0) return { activeMs: 0, items: [], pauses: [] };
  const origin = startOf(sorted[0]);
  const placed: { e: UsageEvent; at: number }[] = [];
  const pauseAt: number[] = [];
  let shift = 0; // time left out so far
  let end = origin; // the latest end of a call so far
  let activeMs = 0;
  for (const e of sorted) {
    const start = startOf(e);
    const gap = start - end;
    if (gap > PAUSE_MS) {
      pauseAt.push(end - origin - shift + PAUSE_WIDTH_MS / 2); // the middle of the short gap drawn instead
      shift += gap - PAUSE_WIDTH_MS;
    } else if (gap > 0) {
      activeMs += gap; // short gaps between calls are part of the work
    }
    activeMs += Math.max(0, start + e.latencyMs - Math.max(start, end));
    placed.push({ e, at: start - origin - shift });
    end = Math.max(end, start + e.latencyMs);
  }
  const span = Math.max(1, ...placed.map(({ e, at }) => at + e.latencyMs));
  return {
    activeMs,
    items: placed.map(({ e, at }) => ({ id: e.id, kind: e.kind, status: callStatus(e), x: at / span, w: Math.max(e.latencyMs / span, 0.004) })),
    pauses: pauseAt.map((p) => p / span),
  };
}
