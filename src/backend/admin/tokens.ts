import type { Client } from "@libsql/client";
import { type Range } from "@/backend/admin/dashboard";

/**
 * The owner's token tracker (Settings, Admin): the tokens and cost of every
 * Claude call made directly to Anthropic, per day and per model, worked out from
 * the model calls the app already saves (usage_events). Only calls whose provider
 * is "anthropic" count: other providers (OpenRouter) and search or page-read
 * credits are left out. Days are UTC. Never shows any text: only counts.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export interface TokenDay {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface TokenTracker {
  range: Range;
  /** First UTC day in the range, YYYY-MM-DD. */
  since: string;
  totals: { calls: number; inputTokens: number; outputTokens: number; costUsd: number };
  /** Newest day first, then model name. */
  days: TokenDay[];
}

export async function anthropicTokens(db: Client, range: Range, now: Date = new Date()): Promise<TokenTracker> {
  const since = new Date(now.getTime() - (range - 1) * DAY_MS).toISOString().slice(0, 10);
  const { rows } = await db.execute({
    sql: `SELECT substr(created_at, 1, 10) AS day, COALESCE(model, 'unknown') AS model,
                 COUNT(*) AS calls, COALESCE(SUM(input_tokens), 0) AS input_tokens,
                 COALESCE(SUM(output_tokens), 0) AS output_tokens, COALESCE(SUM(cost_usd), 0) AS cost_usd
          FROM usage_events
          WHERE provider = 'anthropic' AND kind = 'model' AND substr(created_at, 1, 10) >= ?
          GROUP BY day, model
          ORDER BY day DESC, model`,
    args: [since],
  });

  const days: TokenDay[] = rows.map((r) => ({
    day: String(r.day),
    model: String(r.model),
    calls: Number(r.calls),
    inputTokens: Number(r.input_tokens),
    outputTokens: Number(r.output_tokens),
    costUsd: Number(r.cost_usd),
  }));

  const totals = days.reduce(
    (t, d) => ({ calls: t.calls + d.calls, inputTokens: t.inputTokens + d.inputTokens, outputTokens: t.outputTokens + d.outputTokens, costUsd: t.costUsd + d.costUsd }),
    { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 },
  );

  return { range, since, totals, days };
}
