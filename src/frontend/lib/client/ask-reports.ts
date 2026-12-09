import type { RunSummary } from "@/backend/agent/runner";

/**
 * The reports the floating Ask chat offers on pages without a report of their
 * own (the home page): saved ones only, as Ask answers from a saved report,
 * newest first so the first is the one just finished.
 */
export function askableReports(runs: readonly RunSummary[]): RunSummary[] {
  return runs.filter((r) => r.saved).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Which report the chat asks about after the list loads: the one already
 * chosen while it is still offered, else the newest, else none.
 */
export function pickReport(offered: readonly RunSummary[], chosen: string | null): string | null {
  if (chosen && offered.some((r) => r.runId === chosen)) return chosen;
  return offered[0]?.runId ?? null;
}
