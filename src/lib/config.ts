import { z } from "zod";

/**
 * All settings come from environment variables and are checked here once.
 * Keys that a later step needs (Firecrawl, SEC) are optional now, and each
 * feature asks for its key with `requireSetting`, which gives a clear message.
 */
/** Trims every setting (a key pasted into a secret store often ends with a line break); an empty one counts as unset. */
const emptyToUndefined = (value: unknown) =>
  typeof value === "string" ? (value.trim() === "" ? undefined : value.trim()) : value;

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
  /** For Claude models ("anthropic/..."), called directly instead of through OpenRouter. */
  ANTHROPIC_API_KEY: optionalString,
  FIRECRAWL_API_KEY: optionalString,
  TAVILY_API_KEY: optionalString,
  /** Google search results (search only), tried before Tavily. */
  SERPER_API_KEY: optionalString,
  SEC_EDGAR_USER_AGENT: optionalString,
  LANGSMITH_API_KEY: optionalString,
  LANGSMITH_TRACING: optionalString,
  LANGSMITH_PROJECT: z.preprocess(emptyToUndefined, z.string().default("markavi-next")),
  LANGSMITH_ENDPOINT: optionalString,
  DATABASE_URL: z.preprocess(
    emptyToUndefined,
    z.string().default("file:./data/markavi.db"),
  ),
  DATABASE_AUTH_TOKEN: optionalString,
  /** Needed to create an account. Without it, only the first account can be created (yours). */
  INVITE_CODE: optionalString,
  DAILY_RUN_LIMIT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).default(50)),
  DAILY_COST_LIMIT_USD: z.preprocess(emptyToUndefined, z.coerce.number().min(0).default(1)),
  /** Password reset emails through Brevo. Without both, the reset link is written to the server log. */
  BREVO_API_KEY: optionalString,
  /** The sender address, confirmed in Brevo (Senders, Domains & Dedicated IPs). */
  EMAIL_FROM: z.preprocess(emptyToUndefined, z.string().email().optional()),
  /** The app's own address, used in links in emails. Never taken from the request. */
  APP_URL: z.preprocess(emptyToUndefined, z.string().url().default("http://localhost:3000")),
  // Set by Cloud Run: the running revision, shown in Settings, Admin, Monitoring. Not a secret.
  K_REVISION: optionalString,
});

export type AppConfig = z.infer<typeof configSchema>;

/** What each optional key is for, used in error messages. */
const SETTING_PURPOSE: Partial<Record<keyof AppConfig, string>> = {
  OPENROUTER_API_KEY: "the language model (https://openrouter.ai/keys)",
  ANTHROPIC_API_KEY: "Claude models (https://platform.claude.com/settings/keys)",
  FIRECRAWL_API_KEY: "web search and page reading (https://firecrawl.dev)",
  TAVILY_API_KEY: "the backup for search and page reading (https://tavily.com)",
  SERPER_API_KEY: "Google search results, the backup search before Tavily (https://serper.dev)",
  BREVO_API_KEY: "password reset emails (https://app.brevo.com, SMTP & API, API keys)",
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

/**
 * Tracing to LangSmith is on only when LANGSMITH_TRACING=true and a key is
 * set. LangChain reads these variables itself, so a request for tracing
 * without a key is switched off here, instead of failing in the background.
 * A trace holds the questions, the pages read and the answers.
 */
export function prepareTracing(config: AppConfig, env: Record<string, string | undefined> = process.env): boolean {
  const wanted = config.LANGSMITH_TRACING?.toLowerCase() === "true";
  const on = wanted && Boolean(config.LANGSMITH_API_KEY);
  env.LANGSMITH_TRACING = on ? "true" : "false";
  if (on) env.LANGSMITH_PROJECT = config.LANGSMITH_PROJECT;
  return on;
}

let cached: AppConfig | undefined;

/** The app's settings, read once per process. */
export function getConfig(): AppConfig {
  cached ??= loadConfig();
  return cached;
}
