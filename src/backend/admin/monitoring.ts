import type { Client } from "@libsql/client";
import type { Health } from "@/backend/admin/health";
import { listEvents, type AppEvent } from "@/backend/events";

/** The Monitoring tab (Settings, Admin): health now, the latest events and the last 24 hours in numbers. */
export interface Monitoring {
  health: Health;
  events: AppEvent[];
  last24: { errors: number; warnings: number; refused: number; limits: number; failedCalls: number; calls: number };
}

export async function monitoringView(db: Client, health: Health, now: Date = new Date()): Promise<Monitoring> {
  const since = new Date(now.getTime() - 86_400_000).toISOString();
  const counts = await db.execute({
    sql: `SELECT SUM(level = 'error') AS errors, SUM(level = 'warn') AS warnings,
            SUM(event = 'input.refused') AS refused, SUM(event = 'limit.hit') AS limits
          FROM app_events WHERE created_at >= ?`,
    args: [since],
  });
  const calls = await db.execute({
    sql: `SELECT COUNT(*) AS n, SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS f FROM usage_events WHERE created_at >= ?`,
    args: [since],
  });
  const c = counts.rows[0] ?? {};
  return {
    health,
    events: await listEvents(db, { limit: 50 }),
    last24: {
      errors: Number(c.errors ?? 0),
      warnings: Number(c.warnings ?? 0),
      refused: Number(c.refused ?? 0),
      limits: Number(c.limits ?? 0),
      failedCalls: Number(calls.rows[0]?.f ?? 0),
      calls: Number(calls.rows[0]?.n ?? 0),
    },
  };
}
