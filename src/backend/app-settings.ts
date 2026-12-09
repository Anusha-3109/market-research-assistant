import type { Client } from "@libsql/client";

/**
 * Settings for the whole app, set by the owner in Settings, Admin (the `app_settings`
 * table: one JSON value per key). A key never saved reads as `undefined`.
 */
export async function readAppSetting(db: Client, key: string): Promise<unknown> {
  const { rows } = await db.execute({ sql: `SELECT value_json FROM app_settings WHERE key = ?`, args: [key] });
  if (!rows[0]) return undefined;
  try {
    return JSON.parse(String(rows[0].value_json));
  } catch {
    return undefined;
  }
}

export async function writeAppSetting(db: Client, key: string, value: unknown, now: Date = new Date()): Promise<void> {
  await db.execute({
    sql: `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
          ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    args: [key, JSON.stringify(value), now.toISOString()],
  });
}
