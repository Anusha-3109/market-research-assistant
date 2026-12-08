/** Names of the tools that fetch information; shown in "Source used: …". */
export type ProviderName =
  | "firecrawl"
  | "tavily"
  | "serper"
  | "duckduckgo"
  | "google_news"
  | "plain_reader"
  | "sec_edgar"
  | "wikipedia"
  | "wayback"
  | "cordis";

export const PROVIDER_LABEL: Record<ProviderName, string> = {
  firecrawl: "Firecrawl",
  tavily: "Tavily",
  serper: "Serper (Google results)",
  duckduckgo: "DuckDuckGo",
  google_news: "Google News RSS",
  plain_reader: "Direct download",
  sec_edgar: "SEC EDGAR",
  wikipedia: "Wikipedia",
  wayback: "Internet Archive",
  cordis: "CORDIS (EU research projects)",
};

export interface SearchResult {
  url: string;
  title: string;
  snippet: string;
  /** As the provider gave it: an ISO date, or text such as "3 months ago". */
  published: string | null;
}

export interface PageContent {
  url: string;
  finalUrl: string;
  title: string;
  /** Plain text (or markdown) of the page, with scripts removed and length capped. */
  text: string;
  /** True when the text was cut at the length cap. */
  truncated: boolean;
  /** Set when the text is a saved copy from the Internet Archive, not the live page. */
  archived?: { url: string; savedAt: string };
}

/** What a tool reports about its own cost, for the usage record. */
export interface ProviderCost {
  credits: number | null;
}

export type ProviderFailure =
  | "not_configured"
  | "out_of_credits"
  | "rate_limited"
  | "unavailable"
  | "bad_response"
  | "blocked"
  | "no_results"
  /** The page itself answered 404 or 410: it does not exist, so no other tool is asked for it. */
  | "not_found"
  /** Turned off by the owner in Settings, Admin. */
  | "turned_off";

export class ProviderError extends Error {
  constructor(
    public readonly provider: ProviderName,
    public readonly failure: ProviderFailure,
    message: string,
  ) {
    super(`${PROVIDER_LABEL[provider]}: ${message}`);
    this.name = "ProviderError";
  }
}

/** Maps an HTTP status to a failure kind. */
export function failureFromStatus(status: number): ProviderFailure {
  if (status === 401 || status === 403) return "not_configured";
  if (status === 402) return "out_of_credits";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  return "bad_response";
}

export const MAX_TEXT_CHARS = 60_000;

export function capText(text: string): { text: string; truncated: boolean } {
  return text.length > MAX_TEXT_CHARS
    ? { text: text.slice(0, MAX_TEXT_CHARS), truncated: true }
    : { text, truncated: false };
}
