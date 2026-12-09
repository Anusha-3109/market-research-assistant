import type { RunLimits } from "@/backend/agent/budget";
import type { HowItWorksFacts } from "@/frontend/components/markavi/how-it-works";
import type { EvaluationPage } from "@/backend/eval/results-page";

/**
 * The numbers on the How it works tab: the run limits and daily limits as set
 * in the app, and from the recommended model's final evaluation round the share
 * of companies found and the average model cost of a market run and a deep-dive.
 */
export function howItWorksFacts(page: EvaluationPage | null, limits: RunLimits, daily: { runs: number; costUsd: number }): HowItWorksFacts {
  const runs = page?.final.runs ?? [];
  const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const market = runs.filter((r) => r.scores.market).map((r) => r.usage.costUsd);
  const deep = runs.filter((r) => r.scores.deepDive).map((r) => r.usage.costUsd);
  const recall = page?.final.totals.recall;
  return {
    searches: limits.searches,
    pages: limits.pageReads,
    minutes: Math.round(limits.activeMs / 60_000),
    runCostUsd: limits.costUsd,
    dailyRuns: daily.runs,
    dailyCostUsd: daily.costUsd,
    companiesFound: recall == null ? null : Math.round(recall * 100),
    marketCostUsd: avg(market),
    deepDiveCostUsd: avg(deep),
  };
}
