/**
 * Shows Tavily's credits used and the limit for this month. Does not spend
 * credits. Run with: npm run check:tavily
 */
import { getConfig, requireSetting } from "@/backend/config";
import { TavilyClient } from "@/backend/sources/tavily";

async function main() {
  const client = new TavilyClient({ apiKey: requireSetting(getConfig(), "TAVILY_API_KEY") });
  const usage = await client.usage();
  const left = usage.limit !== null && usage.used !== null ? usage.limit - usage.used : null;
  console.log(`Plan: ${usage.plan ?? "unknown"}`);
  console.log(`Used this month: ${usage.used ?? "unknown"} of ${usage.limit ?? "no limit"} credits`);
  console.log(left === null ? "Credits left: unknown" : `Credits left: ${left}${left <= 0 ? " (none: Tavily is skipped until the reset on the 1st)" : ""}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
