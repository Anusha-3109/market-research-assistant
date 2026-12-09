import { randomUUID } from "node:crypto";
import type { Client } from "@libsql/client";
import { accountTag, cleanFields, log, scrubText, type LogFields, type LogLevel } from "@/backend/log";

/**
 * Events the owner sees in Settings, Admin: input the check refused, limits
 * reached, errors and warnings. Each is written as a log line (log.ts) and
 * saved in `app_events`, so the dashboard can count them and the Monitoring
 * tab can list them after a restart.
 */

export type EventName =
  | "input.refused"
  | "limit.hit"
  | "api.error"
  | "run.failed"
  | "run.interrupted"
  | "credits.low"
  | "spend.high"
  | "run.slow"
  | "run.stuck"
  | "answer.trimmed"
  | "share.created"
  | "share.revoked"
  | "share.opened"
  | "note.saved"
  | "note.deleted";

export interface NewEvent {
  level: LogLevel;
  event: EventName;
  message: string;
  /** Saved only as a short tag, never the ID itself. */
  userId?: string | null;
  detail?: LogFields;
}

export interface AppEvent {
  id: string;
  createdAt: string;
  level: LogLevel;
  event: string;
  account: string | null;
  message: string;
  detail: Record<string, unknown> | null;
}

/** Events older than this are removed. */
export const EVENTS_KEPT_DAYS = 400;
const DAY_MS = 86_400_000;

export async function recordEvent(db: Client, e: NewEvent, now: Date = new Date()): Promise<AppEvent> {
  const account = accountTag(e.userId);
  const detail = e.detail ? cleanFields(e.detail) : null;
  log(e.level, e.event, e.message, { ...(account ? { account } : {}), ...(detail ?? {}) }, now);
  const event: AppEvent = {
    id: randomUUID(),
    createdAt: now.toISOString(),
    level: e.level,
    event: e.event,
    account,
    message: scrubText(e.message),
    detail: detail && Object.keys(detail).length ? detail : null,
  };
  await db.execute({
    sql: `INSERT INTO app_events (id, created_at, level, event, account, message, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [event.id, event.createdAt, event.level, event.event, event.account, event.message, event.detail ? JSON.stringify(event.detail) : null],
  });
  await db.execute({ sql: `DELETE FROM app_events WHERE created_at < ?`, args: [new Date(now.getTime() - EVENTS_KEPT_DAYS * DAY_MS).toISOString()] });
  return event;
}

const pending = new Set<Promise<unknown>>();

/**
 * Records an event without waiting for it (for error answers, which must not
 * fail or slow down because of the record). A failed write is only logged.
 */
export function noteEvent(db: Promise<Client>, e: NewEvent): void {
  const work = db
    .then((client) => recordEvent(client, e))
    .catch((error) => {
      log("warn", "event.unsaved", `Could not save the event ${e.event}`, { error: error instanceof Error ? error.message : String(error) });
    })
    .finally(() => pending.delete(work));
  pending.add(work);
}

/** Waits for events noted but not yet saved (tests). */
export async function flushEvents(): Promise<void> {
  await Promise.all([...pending]);
}

export async function listEvents(db: Client, opts: { limit?: number; since?: string } = {}): Promise<AppEvent[]> {
  const { rows } = await db.execute({
    sql: `SELECT * FROM app_events ${opts.since ? "WHERE created_at >= ?" : ""} ORDER BY created_at DESC, rowid DESC LIMIT ?`,
    args: opts.since ? [opts.since, opts.limit ?? 50] : [opts.limit ?? 50],
  });
  return rows.map((row) => ({
    id: String(row.id),
    createdAt: String(row.created_at),
    level: row.level as LogLevel,
    event: String(row.event),
    account: row.account == null ? null : String(row.account),
    message: String(row.message),
    detail: parseJson(row.detail_json),
  }));
}

function parseJson(value: unknown): Record<string, unknown> | null {
  if (value == null) return null;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Why the input check refused a request, from its messages (never the input itself). */
export function refusalReasons(problems: readonly string[]): string[] {
  const reasons = problems.map((p) =>
    /instructions/i.test(p) ? "instructions" : /web address/i.test(p) ? "web_address" : /ticker/i.test(p) ? "no_ticker" : /missing|too short|too long/i.test(p) ? "length" : "other",
  );
  return [...new Set(reasons)];
}
