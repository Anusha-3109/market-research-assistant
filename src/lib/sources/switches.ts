import type { Client } from "@libsql/client";
import type { ProviderName } from "@/lib/sources/types";

/**
 * Tool switches (Settings, Admin; the owner sets them for every account). A tool that
 * is off is skipped like a tool without a key: the next backup is tried. Each run
 * saves the list it started with, so a change applies to new runs only.
 */
export const TOOLS = ["firecrawl", "tavily", "free", "sec"] as const;
export type ToolName = (typeof TOOLS)[number];

/** The tools that can search and read pages: at least one of them stays on. */
export const SEARCH_TOOLS: readonly ToolName[] = ["firecrawl", "tavily", "free"];

/** Which switch a provider belongs to. The free backups share one switch; Wikipedia is not used by the workflows, so it has none. */
export function toolOf(provider: ProviderName): ToolName | null {
  switch (provider) {
    case "firecrawl":
    case "tavily":
      return provider;
    case "google_news":
    case "duckduckgo":
    case "plain_reader":
      return "free";
    case "sec_edgar":
      return "sec";
    default:
      return null;
  }
}

export function isToolName(value: unknown): value is ToolName {
  return typeof value === "string" && (TOOLS as readonly string[]).includes(value);
}

/** A saved list, cleaned: known names only, once each, in the order of TOOLS. */
export function disabledToolsOf(value: unknown): ToolName[] {
  let list: unknown = value;
  if (typeof value === "string") {
    try {
      list = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return TOOLS.filter((tool) => list.includes(tool));
}

/** Thrown for a list that would leave no way to search; nothing is saved. */
export class ToolSwitchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolSwitchError";
  }
}

export const LAST_SEARCH_TOOL = "Keep at least one of Firecrawl, Tavily or the free backups on, or no research can search.";

export const DEEP_DIVE_OFF = "SEC EDGAR is turned off in Settings, so the incumbent deep-dive cannot start. Ask the owner to turn it on.";

export function checkSwitches(disabled: readonly ToolName[]): void {
  if (SEARCH_TOOLS.every((tool) => disabled.includes(tool))) throw new ToolSwitchError(LAST_SEARCH_TOOL);
}

const KEY = "disabled_tools";

/** The tools turned off for new runs (none until the owner turns one off). */
export async function loadDisabledTools(db: Client): Promise<ToolName[]> {
  const { rows } = await db.execute({ sql: `SELECT value_json FROM app_settings WHERE key = ?`, args: [KEY] });
  return rows[0] ? disabledToolsOf(String(rows[0].value_json)) : [];
}

export async function saveDisabledTools(db: Client, disabled: readonly ToolName[], now: Date = new Date()): Promise<ToolName[]> {
  const clean = disabledToolsOf([...disabled]);
  checkSwitches(clean);
  await db.execute({
    sql: `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
          ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    args: [KEY, JSON.stringify(clean), now.toISOString()],
  });
  return clean;
}
