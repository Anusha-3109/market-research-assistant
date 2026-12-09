/**
 * Shows Firecrawl's credits left in this billing period. Spends none.
 * Run with: npm run check:firecrawl
 */
import { getConfig, requireSetting } from "@/backend/config";

async function main() {
  const key = requireSetting(getConfig(), "FIRECRAWL_API_KEY");
  const response = await fetch("https://api.firecrawl.dev/v2/team/credit-usage", {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await response.json().catch(() => ({}))) as {
    data?: { remainingCredits?: number; planCredits?: number; billingPeriodStart?: string | null; billingPeriodEnd?: string | null };
    error?: string;
  };
  if (!response.ok) throw new Error(`Firecrawl answered ${response.status}: ${body.error ?? "no message"}`);
  const d = body.data ?? {};
  console.log(`Credits left: ${d.remainingCredits ?? "unknown"}${d.planCredits !== undefined ? ` of ${d.planCredits}` : ""}`);
  if (d.billingPeriodEnd) console.log(`Period ends: ${d.billingPeriodEnd}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
