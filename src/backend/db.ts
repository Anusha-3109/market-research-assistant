import { mkdirSync } from "node:fs";
import path from "node:path";
import { createClient, type Client } from "@libsql/client";
import { getConfig } from "@/backend/config";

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
  // Thumbs up (1) or down (0) on a saved report (target 'report') or an Ask answer (its ID), with what it was written with.
  `CREATE TABLE IF NOT EXISTS ratings (
    user_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    target TEXT NOT NULL,
    rating INTEGER NOT NULL,
    reasons_json TEXT NOT NULL DEFAULT '[]',
    comment TEXT,
    model TEXT,
    tone TEXT,
    answer_length TEXT,
    temperature REAL,
    max_tokens INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, run_id, target)
  )`,
  `CREATE INDEX IF NOT EXISTS ratings_updated ON ratings (updated_at)`,
  `CREATE TABLE IF NOT EXISTS reports (
    run_id TEXT PRIMARY KEY REFERENCES runs (id),
    schema_version INTEGER NOT NULL,
    report_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  // Accounts (Step 7). Passwords are stored only as scrypt hashes; sessions only as hashes of their token.
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users (id),
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
  // Password reset links: only a hash of the token; used once, for 30 minutes.
  `CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users (id),
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT
  )`,
  // Reset requests, for the limits per email and per address (kept one day).
  `CREATE TABLE IF NOT EXISTS reset_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL,
    ip TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS reset_requests_time ON reset_requests (created_at)`,
  // Settings for the whole app (the owner sets them in Settings, Admin), e.g. the tools turned off.
  `CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  // What the app noticed (Settings, Admin, Monitoring): refused input, limits reached, errors, warnings.
  // Never what someone typed, a key or an email; the account only as a short tag (log.ts). Kept 400 days.
  `CREATE TABLE IF NOT EXISTS app_events (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
    event TEXT NOT NULL,
    account TEXT,
    message TEXT NOT NULL,
    detail_json TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS app_events_time ON app_events (created_at)`,
  `CREATE INDEX IF NOT EXISTS app_events_event ON app_events (event, created_at)`,
  // Read-only share links of a saved report: only a hash of the token; until expires_at, unless turned off.
  `CREATE TABLE IF NOT EXISTS shares (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    run_id TEXT NOT NULL REFERENCES runs (id),
    user_id TEXT NOT NULL REFERENCES users (id),
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS shares_run ON shares (run_id, expires_at)`,
  // Your own notes on a report's facts: seen only by you, never part of the report.
  `CREATE TABLE IF NOT EXISTS notes (
    run_id TEXT NOT NULL REFERENCES runs (id),
    user_id TEXT NOT NULL REFERENCES users (id),
    fact_id TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (run_id, user_id, fact_id)
  )`,
  // When each step of a run's workflow started, for the run's live step flow (calls are placed under the step running when they started).
  `CREATE TABLE IF NOT EXISTS run_stages (
    run_id TEXT NOT NULL REFERENCES runs (id),
    stage TEXT NOT NULL,
    started_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS run_stages_run ON run_stages (run_id, started_at)`,
  `CREATE TABLE IF NOT EXISTS sign_in_attempts (
    key TEXT PRIMARY KEY,
    failures INTEGER NOT NULL,
    locked_until TEXT,
    updated_at TEXT NOT NULL
  )`,
];

/** Changes to tables that already exist in older databases. Each runs once; a column that exists is skipped. */
const MIGRATIONS: { table: string; column: string; sql: string }[] = [
  { table: "runs", column: "user_id", sql: `ALTER TABLE runs ADD COLUMN user_id TEXT` },
  // The model chosen for the run; empty for runs made before the choice existed (they used the default).
  { table: "runs", column: "model", sql: `ALTER TABLE runs ADD COLUMN model TEXT` },
  // Account settings: the model for new research runs, and the language of the app.
  { table: "users", column: "model", sql: `ALTER TABLE users ADD COLUMN model TEXT` },
  { table: "users", column: "language", sql: `ALTER TABLE users ADD COLUMN language TEXT` },
  // How Ask words its answers (Settings): tone and length.
  { table: "users", column: "answer_tone", sql: `ALTER TABLE users ADD COLUMN answer_tone TEXT` },
  { table: "users", column: "answer_length", sql: `ALTER TABLE users ADD COLUMN answer_length TEXT` },
  // Temperature and token limit (Settings, Admin; the owner only), for the account and saved with each run.
  // Empty means the tested values (temperature 0, no limit).
  { table: "users", column: "temperature", sql: `ALTER TABLE users ADD COLUMN temperature REAL` },
  { table: "users", column: "max_tokens", sql: `ALTER TABLE users ADD COLUMN max_tokens INTEGER` },
  { table: "runs", column: "temperature", sql: `ALTER TABLE runs ADD COLUMN temperature REAL` },
  { table: "runs", column: "max_tokens", sql: `ALTER TABLE runs ADD COLUMN max_tokens INTEGER` },
  // Learning from ratings: ratings before this moment no longer count ("Forget what was learned").
  { table: "users", column: "lessons_from", sql: `ALTER TABLE users ADD COLUMN lessons_from TEXT` },
  // What Ask had learned when it wrote the rated answer (JSON list; empty for reports), to compare with and without.
  { table: "ratings", column: "learned_json", sql: `ALTER TABLE ratings ADD COLUMN learned_json TEXT` },
  // The tools turned off when the run started (Settings, Admin), as a JSON list; empty means all on.
  { table: "runs", column: "disabled_tools", sql: `ALTER TABLE runs ADD COLUMN disabled_tools TEXT` },
  // The language the report is written in (the account's language when the run started); empty means English.
  { table: "runs", column: "language", sql: `ALTER TABLE runs ADD COLUMN language TEXT` },
  // What a tool call did (its query or page address, how much came back), as JSON, for the Usage panel; empty on older rows.
  { table: "usage_events", column: "detail_json", sql: `ALTER TABLE usage_events ADD COLUMN detail_json TEXT` },
];

export async function openDatabase(url: string, authToken?: string): Promise<Client> {
  if (url.startsWith("file:") && !url.includes(":memory:")) {
    mkdirSync(path.dirname(url.slice("file:".length)), { recursive: true });
  }
  const client = createClient({ url, authToken });
  // Another process (the dev server, a script) may be writing at the same moment: wait for it up to 5 s instead of failing.
  if (url.startsWith("file:")) {
    await client.execute("PRAGMA busy_timeout = 5000");
    // WAL lets the app and a script (an evaluation run) read and write at the same time.
    if (!url.includes(":memory:")) await client.execute("PRAGMA journal_mode = WAL");
  }
  for (const statement of SCHEMA) {
    await client.execute(statement);
  }
  for (const m of MIGRATIONS) {
    const { rows } = await client.execute(`PRAGMA table_info(${m.table})`);
    if (!rows.some((r) => r.name === m.column)) await client.execute(m.sql);
  }
  await client.execute(`CREATE INDEX IF NOT EXISTS runs_user ON runs (user_id, created_at)`);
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
