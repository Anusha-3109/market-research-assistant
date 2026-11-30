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
export function waitText(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 1) return "less than a minute";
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
export function limitNotice(use: DailyUse, limits: DailyLimits, now: Date, what: { runs: boolean } = { runs: true }): LimitNotice | null {
  const again = `The limit starts again at midnight UTC (in ${waitText(nextReset(now).getTime() - now.getTime())}).`;
  if (what.runs && use.runs >= limits.runs) {
    return { title: `You've used today's ${limits.runs} research runs.`, detail: `${again} Your reports and questions still work.` };
  }
  if (use.costUsd >= limits.costUsd) {
    return {
      title: `You've used today's $${limits.costUsd.toFixed(2)} of research.`,
      detail: `${again} Your reports still open; new research and questions wait until then.`,
    };
  }
  return null;
}
