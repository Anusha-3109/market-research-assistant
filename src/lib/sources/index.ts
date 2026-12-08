import { getConfig, type AppConfig } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { FetchCache } from "@/lib/sources/cache";
import { FirecrawlClient } from "@/lib/sources/firecrawl";
import { SerperClient } from "@/lib/sources/serper";
import { SecClient } from "@/lib/sources/sec";
import { CordisClient } from "@/lib/sources/cordis";
import { TavilyClient } from "@/lib/sources/tavily";
import type { ToolName } from "@/lib/sources/switches";
import { SourceTools } from "@/lib/sources/tools";
import { UsageRecorder } from "@/lib/usage/recorder";

/**
 * Builds the source tools for one run from the app's settings. Without a
 * Firecrawl key the backups are used (Serper and Tavily when their keys are set, then the free ones); without the SEC contact line the
 * SEC tools explain what is missing when they are called. Tools turned off for the run are skipped.
 */
export async function createSourceTools(runId: string, config: AppConfig = getConfig(), disabled: readonly ToolName[] = []): Promise<SourceTools> {
  const db = await getDatabase();
  return new SourceTools({
    runId,
    recorder: new UsageRecorder(db),
    cache: new FetchCache(db),
    firecrawl: config.FIRECRAWL_API_KEY ? new FirecrawlClient({ apiKey: config.FIRECRAWL_API_KEY }) : null,
    tavily: config.TAVILY_API_KEY ? new TavilyClient({ apiKey: config.TAVILY_API_KEY }) : null,
    serper: config.SERPER_API_KEY ? new SerperClient({ apiKey: config.SERPER_API_KEY }) : null,
    sec: config.SEC_EDGAR_USER_AGENT ? new SecClient({ userAgent: config.SEC_EDGAR_USER_AGENT }) : null,
    cordis: new CordisClient(),
    disabled,
  });
}

export { SourceTools, describeSourceUsed, AllProvidersFailedError } from "@/lib/sources/tools";
export { toSource, wrapUntrusted, contentHash } from "@/lib/sources/untrusted";
export { extractSection } from "@/lib/sources/sec";
