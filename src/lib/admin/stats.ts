import type { Client } from "@libsql/client";

/**
 * The owner's dashboard (Settings, Admin), from what the app already records.
 * Cost counts every recorded step (research, questions, evaluation and scripts);
 * answers, reports and accounts count only what accounts did. Days are UTC.
 */
export interface AdminStats {
  costToday: number;
  cost7Days: number;
  /** The last 7 days, oldest first, today last. */
  perDay: { day: string; costUsd: number }[];
  runsToday: number;
  questionsToday: number;
  /** Runs of the last 7 days that have ended (done, stopped or failed), and how many of them were saved. */
  finishedRuns7Days: number;
  savedReports7Days: number;
  activeAccounts7Days: number;
  accounts: number;
}

const DAY_MS = 86_400_000;

export async function adminStats(db: Client, now: Date = new Date()): Promise<AdminStats> {
  const today = now.toISOString().slice(0, 10);
  const days = Array.from({ length: 7 }, (_, i) => new Date(now.getTime() - (6 - i) * DAY_MS).toISOString().slice(0, 10));
  const since = days[0];

  const cost = await db.execute({
    sql: `SELECT substr(created_at, 1, 10) AS day, COALESCE(SUM(cost_usd), 0) AS c FROM usage_events WHERE substr(created_at, 1, 10) >= ? GROUP BY day`,
    args: [since],
  });
  const byDay = new Map(cost.rows.map((r) => [String(r.day), Number(r.c)]));
  const perDay = days.map((day) => ({ day, costUsd: Math.round((byDay.get(day) ?? 0) * 10_000) / 10_000 }));

  const one = async (sql: string, args: (string | number)[]) => Number((await db.execute({ sql, args })).rows[0]?.n ?? 0);
  const runsToday = await one(`SELECT COUNT(*) AS n FROM runs WHERE user_id IS NOT NULL AND substr(created_at, 1, 10) = ?`, [today]);
  const questionsToday = await one(
    `SELECT COUNT(*) AS n FROM questions q JOIN runs r ON r.id = q.run_id WHERE r.user_id IS NOT NULL AND substr(q.created_at, 1, 10) = ?`,
    [today],
  );
  const finishedRuns7Days = await one(
    `SELECT COUNT(*) AS n FROM runs WHERE user_id IS NOT NULL AND status IN ('done', 'stopped', 'failed') AND substr(created_at, 1, 10) >= ?`,
    [since],
  );
  const savedReports7Days = await one(
    `SELECT COUNT(*) AS n FROM runs r JOIN reports p ON p.run_id = r.id WHERE r.user_id IS NOT NULL AND substr(r.created_at, 1, 10) >= ?`,
    [since],
  );
  const activeAccounts7Days = await one(`SELECT COUNT(DISTINCT user_id) AS n FROM runs WHERE user_id IS NOT NULL AND substr(created_at, 1, 10) >= ?`, [since]);
  const accounts = await one(`SELECT COUNT(*) AS n FROM users`, []);

  return {
    costToday: perDay[6].costUsd,
    cost7Days: Math.round(perDay.reduce((s, d) => s + d.costUsd, 0) * 10_000) / 10_000,
    perDay,
    runsToday,
    questionsToday,
    finishedRuns7Days,
    savedReports7Days,
    activeAccounts7Days,
    accounts,
  };
}
