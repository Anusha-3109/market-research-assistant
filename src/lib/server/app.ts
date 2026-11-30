import type { Client } from "@libsql/client";
import { MAX_QUESTIONS_PER_REPORT } from "@/lib/agent/ask";
import { DEFAULT_LIMITS, RunBudget } from "@/lib/agent/budget";
import { OpenRouterCaller, type ModelCaller } from "@/lib/agent/model";
import { ResearchRunner } from "@/lib/agent/runner";
import { getConfig } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { UsageRecorder } from "@/lib/usage/recorder";

/**
 * What the API routes use: one runner per server process (it knows which runs
 * are being worked on), the database, and the model for "Ask about this report".
 * Tests replace it with fakes through setAppForTests().
 */
export interface AppServices {
  runner: ResearchRunner;
  db(): Promise<Client>;
  askModel(runId: string): Promise<ModelCaller>;
}

function realApp(): AppServices {
  return {
    runner: new ResearchRunner(),
    db: () => getDatabase(),
    async askModel(runId) {
      const db = await getDatabase();
      const askId = `ask:${runId}`;
      // Questions have their own small budget, apart from the research run's.
      const budget = new RunBudget(db, askId, { ...DEFAULT_LIMITS, modelCalls: MAX_QUESTIONS_PER_REPORT, costUsd: 0.1 });
      return new OpenRouterCaller(askId, new UsageRecorder(db), budget, getConfig());
    },
  };
}

// Kept on globalThis so the development server's reloads do not lose track of running runs.
const holder = globalThis as unknown as { __markaviApp?: AppServices };

export function getApp(): AppServices {
  holder.__markaviApp ??= realApp();
  return holder.__markaviApp;
}

export function setAppForTests(app: AppServices | undefined): void {
  holder.__markaviApp = app;
}
