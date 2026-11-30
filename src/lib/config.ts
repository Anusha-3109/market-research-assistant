import { z } from "zod";

/**
 * All settings come from environment variables and are checked here once.
 * Keys that a later step needs (Firecrawl, SEC) are optional now, and each
 * feature asks for its key with `requireSetting`, which gives a clear message.
 */
const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalString = z.preprocess(emptyToUndefined, z.string().optional());

const configSchema = z.object({
  OPENROUTER_API_KEY: optionalString,
  OPENROUTER_BASE_URL: z.preprocess(
    emptyToUndefined,
    z.string().url().default("https://openrouter.ai/api/v1"),
  ),
  OPENROUTER_MODEL: z.preprocess(
    emptyToUndefined,
    z.string().default("openai/gpt-4.1-mini"),
  ),
  FIRECRAWL_API_KEY: optionalString,
  TAVILY_API_KEY: optionalString,
  SEC_EDGAR_USER_AGENT: optionalString,
  LANGSMITH_API_KEY: optionalString,
  DATABASE_URL: z.preprocess(
    emptyToUndefined,
    z.string().default("file:./data/markavi.db"),
  ),
  DATABASE_AUTH_TOKEN: optionalString,
});

export type AppConfig = z.infer<typeof configSchema>;

/** What each optional key is for, used in error messages. */
const SETTING_PURPOSE: Partial<Record<keyof AppConfig, string>> = {
  OPENROUTER_API_KEY: "the language model (https://openrouter.ai/keys)",
  FIRECRAWL_API_KEY: "web search and page reading (https://firecrawl.dev)",
  TAVILY_API_KEY: "the backup for search and page reading (https://tavily.com)",
  SEC_EDGAR_USER_AGENT:
    "SEC filings; SEC asks for an app name and a contact email, e.g. 'Markavi you@example.com'",
};

export class MissingSettingError extends Error {
  constructor(public readonly setting: keyof AppConfig) {
    const purpose = SETTING_PURPOSE[setting];
    super(
      `${setting} is not set. Add it to .env.local.${purpose ? ` It is used for ${purpose}.` : ""}`,
    );
    this.name = "MissingSettingError";
  }
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid settings in .env.local: ${problems}`);
  }
  return result.data;
}

/** Returns a setting's value, or throws a message naming the missing key. */
export function requireSetting<K extends keyof AppConfig>(
  config: AppConfig,
  key: K,
): NonNullable<AppConfig[K]> {
  const value = config[key];
  if (value === undefined || value === null || value === "") {
    throw new MissingSettingError(key);
  }
  return value as NonNullable<AppConfig[K]>;
}

let cached: AppConfig | undefined;

/** The app's settings, read once per process. */
export function getConfig(): AppConfig {
  cached ??= loadConfig();
  return cached;
}
