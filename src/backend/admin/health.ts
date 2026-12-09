import type { Client } from "@libsql/client";
import { THRESHOLDS } from "@/backend/admin/alerts";
import { servicesStatus, type CreditReaders, type ServicesStatus } from "@/backend/admin/services";
import type { AppConfig } from "@/backend/config";
import { recordEvent, type NewEvent } from "@/backend/events";

/**
 * The health check behind /api/status. Google's uptime check calls it every
 * few minutes; each call also looks at what the alerts watch (credits, the
 * day's spend, slow or stuck runs) and writes one warning when a threshold is
 * crossed, at most once an hour for the same thing.
 */

export interface Health {
  ok: boolean;
  database: { ok: boolean; ms: number };
  services: ServicesStatus | null;
  /** Runs marked "running" with no change for THRESHOLDS.stuckRunMinutes. */
  stuckRuns: number;
  /** Runs still working after THRESHOLDS.slowRunMinutes (and not stuck). */
  slowRuns: number;
  spendTodayUsd: number;
  revision: string | null;
  upSeconds: number;
  checkedAt: string;
}

export interface HealthDeps {
  readers?: CreditReaders;
  /**
   * Closes stuck runs this server is not working on (the runner marks them interrupted, as when
   * they are opened), so one restart does not warn every hour. Without it they are only counted.
   */
  settleStuck?: (runIds: string[]) => Promise<void>;
  now?: () => Date;
  upSeconds?: () => number;
}

const MIN = 60_000;
const warned = new Map<string, number>();

export function clearWarningsForTests(): void {
  warned.clear();
}

async function warnOnce(db: Client, key: string, e: NewEvent, now: Date): Promise<void> {
  const last = warned.get(key);
  if (last !== undefined && now.getTime() - last < 60 * MIN) return;
  warned.set(key, now.getTime());
  try {
    await recordEvent(db, e, now);
  } catch {
    // A warning that could not be saved is still in the log line.
  }
}

export async function checkHealth(db: Client, config: AppConfig, deps: HealthDeps = {}): Promise<Health> {
  const now = (deps.now ?? (() => new Date()))();
  const started = Date.now();
  let dbOk = true;
  try {
    await db.execute("SELECT 1");
  } catch {
    dbOk = false;
  }
  const database = { ok: dbOk, ms: Date.now() - started };
  const base = { revision: config.K_REVISION ?? null, upSeconds: Math.round((deps.upSeconds ?? process.uptime)()), checkedAt: now.toISOString() };
  if (!dbOk) return { ok: false, database, services: null, stuckRuns: 0, slowRuns: 0, spendTodayUsd: 0, ...base };

  const iso = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * MIN).toISOString();
  const count = async (sql: string, args: string[]) => Number((await db.execute({ sql, args })).rows[0]?.n ?? 0);
  const stuckSql = `SELECT id FROM runs WHERE status = 'running' AND updated_at < ?`;
  if (deps.settleStuck) {
    const ids = (await db.execute({ sql: stuckSql, args: [iso(THRESHOLDS.stuckRunMinutes)] })).rows.map((r) => String(r.id));
    if (ids.length) await deps.settleStuck(ids).catch(() => undefined);
  }
  const stuckRuns = await count(`SELECT COUNT(*) AS n FROM (${stuckSql})`, [iso(THRESHOLDS.stuckRunMinutes)]);
  const slowRuns = await count(`SELECT COUNT(*) AS n FROM runs WHERE status = 'running' AND created_at < ? AND updated_at >= ?`, [
    iso(THRESHOLDS.slowRunMinutes),
    iso(THRESHOLDS.stuckRunMinutes),
  ]);
  const today = now.toISOString().slice(0, 10);
  const spend = await db.execute({ sql: `SELECT COALESCE(SUM(cost_usd), 0) AS c FROM usage_events WHERE substr(created_at, 1, 10) = ?`, args: [today] });
  const spendTodayUsd = Math.round(Number(spend.rows[0]?.c ?? 0) * 10_000) / 10_000;
  const services = await servicesStatus(config, deps.readers, () => now.getTime());

  for (const name of ["firecrawl", "tavily"] as const) {
    const left = services[name].creditsLeft;
    if (left !== null && left < THRESHOLDS.creditsLow) {
      await warnOnce(db, `credits:${name}`, { level: "warn", event: "credits.low", message: `${name === "firecrawl" ? "Firecrawl" : "Tavily"} has ${left} credits left`, detail: { service: name, creditsLeft: left } }, now);
    }
  }
  if (spendTodayUsd > THRESHOLDS.spendPerDayUsd) {
    await warnOnce(db, `spend:${today}`, { level: "warn", event: "spend.high", message: `Model cost today is $${spendTodayUsd.toFixed(2)}`, detail: { costUsd: spendTodayUsd } }, now);
  }
  if (slowRuns > 0) {
    await warnOnce(db, "slow", { level: "warn", event: "run.slow", message: `${slowRuns} run(s) working for over ${THRESHOLDS.slowRunMinutes} min`, detail: { runs: slowRuns } }, now);
  }
  if (stuckRuns > 0) {
    await warnOnce(db, "stuck", { level: "warn", event: "run.stuck", message: `${stuckRuns} run(s) marked running with no change for ${THRESHOLDS.stuckRunMinutes} min`, detail: { runs: stuckRuns } }, now);
  }
  return { ok: true, database, services, stuckRuns, slowRuns, spendTodayUsd, ...base };
}
