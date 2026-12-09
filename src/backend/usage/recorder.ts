import { randomUUID } from "node:crypto";
import type { Client } from "@libsql/client";
import type { MeasuredUsage, RunTotals, UsageDetail, UsageEvent, UsageKind } from "@/backend/usage/types";

export interface StepInfo {
  runId: string;
  step: string;
  kind: UsageKind;
  provider: string;
  model?: string | null;
  /** The query or page address of a tool call, shown in the Usage panel (cleaned by cleanTarget). */
  target?: string;
}

/**
 * A query or address as it may be saved and shown: one line, no control
 * characters, a web address without its query string or fragment (they can
 * carry tokens), at most 160 characters.
 */
export function cleanTarget(target: string): string {
  let text = target.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      text = `${url.origin}${url.pathname}`.replace(/\/$/, "");
    } catch {
      text = text.replace(/[?#].*$/, "");
    }
  }
  return text.length > 160 ? `${text.slice(0, 159)}…` : text;
}

/** True for a page that does not exist (404 or 410), also when it was remembered as missing. */
function isMissingPage(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { failure?: unknown; fallbacks?: { failure?: unknown }[] };
  return e.failure === "not_found" || (Array.isArray(e.fallbacks) && e.fallbacks.some((f) => f.failure === "not_found"));
}

function detailOf(info: StepInfo, measured: MeasuredUsage, error?: unknown): UsageDetail | null {
  const detail: UsageDetail = {};
  if (info.target) detail.target = cleanTarget(info.target);
  if (isMissingPage(error)) detail.missing = true;
  if (measured.count != null && Number.isFinite(measured.count)) {
    detail.count = Math.max(0, Math.round(measured.count));
    detail.unit = measured.unit ?? "items";
  }
  return Object.keys(detail).length > 0 ? detail : null;
}

/**
 * Records usage one step at a time. Each row is written as soon as its step
 * ends, successful or not, so a run that is stopped or fails keeps the usage
 * of every step that finished before it.
 */
export class UsageRecorder {
  constructor(
    private readonly db: Client,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Runs `work`, then saves one usage row. `measure` turns the result into
   * tokens, credits and cost. If `work` throws, the row is saved with status
   * "error" and the error is passed on.
   */
  async track<T>(
    info: StepInfo,
    work: () => Promise<T>,
    measure: (result: T) => MeasuredUsage | Promise<MeasuredUsage>,
  ): Promise<{ result: T; event: UsageEvent }> {
    const started = this.now();
    let result: T;
    try {
      result = await work();
    } catch (error) {
      await this.save(info, {}, this.now() - started, error);
      throw error;
    }
    const latencyMs = this.now() - started;
    let measured: MeasuredUsage = {};
    try {
      measured = await measure(result);
    } catch {
      measured = { costSource: "unknown" };
    }
    const event = await this.save(info, measured, latencyMs);
    return { result, event };
  }

  async save(
    info: StepInfo,
    measured: MeasuredUsage,
    latencyMs: number,
    error?: unknown,
  ): Promise<UsageEvent> {
    const event: UsageEvent = {
      id: randomUUID(),
      runId: info.runId,
      step: info.step,
      kind: info.kind,
      provider: info.provider,
      model: measured.model ?? info.model ?? null,
      inputTokens: measured.inputTokens ?? null,
      outputTokens: measured.outputTokens ?? null,
      credits: measured.credits ?? null,
      costUsd: measured.costUsd ?? null,
      costSource: measured.costSource ?? (measured.costUsd != null ? "reported" : "unknown"),
      latencyMs: Math.max(0, Math.round(latencyMs)),
      status: error === undefined ? "ok" : "error",
      error: error === undefined ? null : describeError(error),
      createdAt: new Date(this.now()).toISOString(),
      detail: detailOf(info, measured, error),
    };
    await this.db.execute({
      sql: `INSERT INTO usage_events (id, run_id, step, kind, provider, model, input_tokens,
              output_tokens, credits, cost_usd, cost_source, latency_ms, status, error, created_at, detail_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        event.id,
        event.runId,
        event.step,
        event.kind,
        event.provider,
        event.model,
        event.inputTokens,
        event.outputTokens,
        event.credits,
        event.costUsd,
        event.costSource,
        event.latencyMs,
        event.status,
        event.error,
        event.createdAt,
        event.detail ? JSON.stringify(event.detail) : null,
      ],
    });
    return event;
  }

  async listRun(runId: string): Promise<UsageEvent[]> {
    const rows = await this.db.execute({
      sql: `SELECT * FROM usage_events WHERE run_id = ? ORDER BY created_at, rowid`,
      args: [runId],
    });
    return rows.rows.map((row) => ({
      id: String(row.id),
      runId: String(row.run_id),
      step: String(row.step),
      kind: row.kind as UsageKind,
      provider: String(row.provider),
      model: row.model == null ? null : String(row.model),
      inputTokens: row.input_tokens == null ? null : Number(row.input_tokens),
      outputTokens: row.output_tokens == null ? null : Number(row.output_tokens),
      credits: row.credits == null ? null : Number(row.credits),
      costUsd: row.cost_usd == null ? null : Number(row.cost_usd),
      costSource: row.cost_source as UsageEvent["costSource"],
      latencyMs: Number(row.latency_ms),
      status: row.status as UsageEvent["status"],
      error: row.error == null ? null : String(row.error),
      createdAt: String(row.created_at),
      detail: parseDetail(row.detail_json),
    }));
  }

  async totals(runId: string): Promise<RunTotals> {
    return summarise(runId, await this.listRun(runId));
  }
}

function parseDetail(value: unknown): UsageDetail | null {
  if (value == null) return null;
  try {
    const parsed = JSON.parse(String(value)) as UsageDetail;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function summarise(runId: string, events: UsageEvent[]): RunTotals {
  return events.reduce<RunTotals>(
    (sum, e) => ({
      runId,
      steps: sum.steps + 1,
      failedSteps: sum.failedSteps + (e.status === "error" ? 1 : 0),
      inputTokens: sum.inputTokens + (e.inputTokens ?? 0),
      outputTokens: sum.outputTokens + (e.outputTokens ?? 0),
      credits: sum.credits + (e.credits ?? 0),
      costUsd: sum.costUsd + (e.costUsd ?? 0),
      // A model call with no known cost makes the USD total a minimum.
      // Searches and page reads are billed in provider credits, counted apart.
      costIncomplete: sum.costIncomplete || (e.kind === "model" && e.costSource === "unknown"),
      latencyMs: sum.latencyMs + e.latencyMs,
    }),
    {
      runId,
      steps: 0,
      failedSteps: 0,
      inputTokens: 0,
      outputTokens: 0,
      credits: 0,
      costUsd: 0,
      costIncomplete: false,
      latencyMs: 0,
    },
  );
}

/** Error text for the usage log, without secrets that may sit in a message. */
export function describeError(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[redacted key]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[redacted]")
    .slice(0, 500);
}
