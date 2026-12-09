import type { AppConfig } from "@/backend/config";
import { TavilyClient } from "@/backend/sources/tavily";

/**
 * The data services the research depends on, for the owner: whether each
 * key is set (never the key) and the credits left. Reading the credits
 * spends none; the answer is kept for 10 minutes so pages stay quick.
 */

export interface ServiceCredits {
  keySet: boolean;
  /** Credits left this period; null when unknown (no key, or the service did not answer). */
  creditsLeft: number | null;
  /** Why the credits are unknown although a key is set. */
  problem: string | null;
}

export interface ServicesStatus {
  firecrawl: ServiceCredits;
  tavily: ServiceCredits;
  openrouter: { keySet: boolean; model: string };
  /** Claude models are called with this key (llm.ts); only whether it is set, never the key. */
  anthropic: { keySet: boolean };
  /** Google search results (search only); only whether the key is set. */
  serper: { keySet: boolean };
  sec: { contactSet: boolean };
  checkedAt: string;
}

export interface CreditReaders {
  firecrawl(key: string): Promise<number | null>;
  tavily(key: string): Promise<number | null>;
}

const TIMEOUT_MS = 8_000;

export const LIVE_READERS: CreditReaders = {
  async firecrawl(key) {
    const response = await fetch("https://api.firecrawl.dev/v2/team/credit-usage", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Firecrawl answered ${response.status}`);
    const body = (await response.json()) as { data?: { remainingCredits?: number } };
    return typeof body.data?.remainingCredits === "number" ? body.data.remainingCredits : null;
  },
  async tavily(key) {
    const usage = await new TavilyClient({ apiKey: key }).usage();
    return usage.limit !== null && usage.used !== null ? usage.limit - usage.used : null;
  },
};

export const SERVICES_CACHE_MS = 10 * 60_000;
let cached: { at: number; value: ServicesStatus } | undefined;
let defaultReaders: CreditReaders = LIVE_READERS;

export function clearServicesCacheForTests(): void {
  cached = undefined;
}

/** Tests read made-up credits instead of asking the real services. */
export function setCreditReadersForTests(readers: CreditReaders | undefined): void {
  defaultReaders = readers ?? LIVE_READERS;
  cached = undefined;
}

async function credits(key: string | undefined, read: (key: string) => Promise<number | null>): Promise<ServiceCredits> {
  if (!key) return { keySet: false, creditsLeft: null, problem: null };
  try {
    return { keySet: true, creditsLeft: await read(key), problem: null };
  } catch (error) {
    const text = error instanceof Error ? error.message : "no answer";
    // Never pass on a message that could hold the key.
    return { keySet: true, creditsLeft: null, problem: text.includes(key) ? "no answer" : text.slice(0, 120) };
  }
}

export async function servicesStatus(
  config: AppConfig,
  readers: CreditReaders = defaultReaders,
  now: () => number = Date.now,
): Promise<ServicesStatus> {
  if (cached && now() - cached.at < SERVICES_CACHE_MS) return cached.value;
  const [firecrawl, tavily] = await Promise.all([credits(config.FIRECRAWL_API_KEY, readers.firecrawl), credits(config.TAVILY_API_KEY, readers.tavily)]);
  const value: ServicesStatus = {
    firecrawl,
    tavily,
    openrouter: { keySet: Boolean(config.OPENROUTER_API_KEY), model: config.OPENROUTER_MODEL },
    anthropic: { keySet: Boolean(config.ANTHROPIC_API_KEY) },
    serper: { keySet: Boolean(config.SERPER_API_KEY) },
    sec: { contactSet: Boolean(config.SEC_EDGAR_USER_AGENT) },
    checkedAt: new Date(now()).toISOString(),
  };
  cached = { at: now(), value };
  return value;
}
