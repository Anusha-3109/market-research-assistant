import { translator, type Translate } from "@/backend/i18n/translate";

/**
 * The daily limits' wording, shared by the server (the 429 answer) and the
 * start screen (the notice shown before you type). No Node-only imports here.
 */

export interface DailyUse {
  runs: number;
  costUsd: number;
}

export interface DailyLimits {
  runs: number;
  costUsd: number;
}

/** The next midnight in UTC, when the limits start again. */
export function nextReset(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

/** "4 h 12 min", "35 min", "less than a minute". */
export function waitText(ms: number, t: Translate = translator("en")): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 1) return t("limits.lessThanMinute");
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

export interface LimitNotice {
  title: string;
  detail: string;
}

/**
 * The notice for a reached limit, or null. With runs: false (a question about a
 * report) only the cost limit applies.
 */
export function limitNotice(
  use: DailyUse,
  limits: DailyLimits,
  now: Date,
  what: { runs: boolean } = { runs: true },
  t: Translate = translator("en"),
): LimitNotice | null {
  const again = t("limits.again", { wait: waitText(nextReset(now).getTime() - now.getTime(), t) });
  if (what.runs && use.runs >= limits.runs) {
    return { title: t("limits.runsTitle", { runs: limits.runs }), detail: t("limits.runsDetail", { again }) };
  }
  if (use.costUsd >= limits.costUsd) {
    return { title: t("limits.costTitle", { cost: limits.costUsd.toFixed(2) }), detail: t("limits.costDetail", { again }) };
  }
  return null;
}
