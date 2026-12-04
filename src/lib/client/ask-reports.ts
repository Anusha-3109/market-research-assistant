import type { RunSummary } from "@/lib/agent/runner";

/**
 * The reports the floating Ask chat offers on pages without a report of their
 * own (the home page): saved ones only, as Ask answers from a saved report,
 * newest first so the first is the one just finished.
 */
export function askableReports(runs: readonly RunSummary[]): RunSummary[] {
  return runs.filter((r) => r.saved).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
