import { createHash } from "node:crypto";
import type { Client } from "@libsql/client";

export const HOUR = 60 * 60 * 1000;
export const TTL = {
  search: 24 * HOUR,
  page: 24 * HOUR,
  sec: 7 * 24 * HOUR,
  /** EU projects change rarely (a new project, an end date). */
  cordis: 7 * 24 * HOUR,
  /** A page that answered "not found": not asked for again for a day. */
  missing: 24 * HOUR,
} as const;

export function cacheKey(operation: string, input: unknown): string {
  return createHash("sha256").update(JSON.stringify([operation, input])).digest("hex");
}

/** Recently fetched results, so the same search or page is not paid for twice. */
export class FetchCache {
  constructor(
    private readonly db: Client,
    private readonly now: () => number = Date.now,
  ) {}

  async get<T>(key: string): Promise<{ value: T; provider: string } | null> {
    const { rows } = await this.db.execute({
      sql: `SELECT provider, value_json FROM fetch_cache WHERE key = ? AND expires_at > ?`,
      args: [key, new Date(this.now()).toISOString()],
    });
    const row = rows[0];
    return row ? { value: JSON.parse(String(row.value_json)) as T, provider: String(row.provider) } : null;
  }

  async set(key: string, provider: string, value: unknown, ttlMs: number): Promise<void> {
    const now = this.now();
    await this.db.execute({
      sql: `INSERT INTO fetch_cache (key, provider, value_json, created_at, expires_at) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (key) DO UPDATE SET provider = excluded.provider, value_json = excluded.value_json,
              created_at = excluded.created_at, expires_at = excluded.expires_at`,
      args: [key, provider, JSON.stringify(value), new Date(now).toISOString(), new Date(now + ttlMs).toISOString()],
    });
  }
}
