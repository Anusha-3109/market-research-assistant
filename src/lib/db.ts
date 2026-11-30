import { mkdirSync } from "node:fs";
import path from "node:path";
import { createClient, type Client } from "@libsql/client";
import { getConfig } from "@/lib/config";

/**
 * SQLite through libsql. Locally a file (DATABASE_URL=file:./data/markavi.db);
 * when deployed, the same code can point to a hosted libsql database.
 */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS usage_events (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    step TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('model', 'search', 'page_read')),
    provider TEXT NOT NULL,
    model TEXT,
    input_tokens INTEGER,
    output_tokens INTEGER,
    credits REAL,
    cost_usd REAL,
    cost_source TEXT NOT NULL CHECK (cost_source IN ('reported', 'estimated', 'unknown')),
    latency_ms INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('ok', 'error')),
    error TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS usage_events_run ON usage_events (run_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    mode TEXT NOT NULL CHECK (mode IN ('market', 'deep_dive')),
    input_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'waiting_review', 'stopped', 'done', 'failed')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sources (
    run_id TEXT NOT NULL REFERENCES runs (id),
    id TEXT NOT NULL,
    url TEXT NOT NULL,
    type TEXT NOT NULL,
    official INTEGER NOT NULL,
    source_json TEXT NOT NULL,
    PRIMARY KEY (run_id, id)
  )`,
  `CREATE TABLE IF NOT EXISTS fetch_cache (
    key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    value_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS run_controls (
    run_id TEXT PRIMARY KEY,
    stop_requested INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    question TEXT NOT NULL,
    answer_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS questions_run ON questions (run_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS reports (
    run_id TEXT PRIMARY KEY REFERENCES runs (id),
    schema_version INTEGER NOT NULL,
    report_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
];

export async function openDatabase(url: string, authToken?: string): Promise<Client> {
  if (url.startsWith("file:") && !url.includes(":memory:")) {
    mkdirSync(path.dirname(url.slice("file:".length)), { recursive: true });
  }
  const client = createClient({ url, authToken });
  for (const statement of SCHEMA) {
    await client.execute(statement);
  }
  return client;
}

let shared: Promise<Client> | undefined;

/** The app's database, opened and migrated once per process. */
export function getDatabase(): Promise<Client> {
  if (!shared) {
    const config = getConfig();
    shared = openDatabase(config.DATABASE_URL, config.DATABASE_AUTH_TOKEN);
    shared.catch(() => {
      shared = undefined;
    });
  }
  return shared;
}
