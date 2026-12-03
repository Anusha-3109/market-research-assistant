/**
 * What the alerts watch, in one place: the health check (health.ts) writes a
 * warning line when one is crossed, the Monitoring tab shows them, and the
 * Google Cloud alert policies (docs/deployment.md) use the same numbers.
 */
export const THRESHOLDS = {
  /** Firecrawl or Tavily credits left below this. */
  creditsLow: 100,
  /** Model cost of the current UTC day above this, in USD (all accounts). */
  spendPerDayUsd: 3,
  /** A run still working after this many minutes. */
  slowRunMinutes: 8,
  /** A run marked "running" with no change for this many minutes: its server likely stopped. */
  stuckRunMinutes: 15,
  /** More error lines than this in errorWindowMinutes. */
  errorsInWindow: 10,
  errorWindowMinutes: 15,
  /** The uptime check fails for this long before the alert. */
  downMinutes: 5,
} as const;

export type AlertId = "down" | "errors" | "credits" | "spend" | "slow";

/** The alerts as shown in the Monitoring tab, in order. */
export const ALERTS: readonly AlertId[] = ["down", "errors", "credits", "spend", "slow"];
