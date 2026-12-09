import { getConfig, type AppConfig } from "@/backend/config";
import { getDatabase } from "@/backend/db";
import { FetchCache } from "@/backend/sources/cache";
import { FirecrawlClient } from "@/backend/sources/firecrawl";
import { SerperClient } from "@/backend/sources/serper";
import { SecClient } from "@/backend/sources/sec";
import { CordisClient } from "@/backend/sources/cordis";
import { TavilyClient } from "@/backend/sources/tavily";
import type { ToolName } from "@/backend/sources/switches";
import { SourceTools } from "@/backend/sources/tools";
import { UsageRecorder } from "@/backend/usage/recorder";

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

export { SourceTools, describeSourceUsed, AllProvidersFailedError } from "@/backend/sources/tools";
export { toSource, wrapUntrusted, contentHash } from "@/backend/sources/untrusted";
export { extractSection } from "@/backend/sources/sec";
