import type { Client } from "@libsql/client";
import { MAX_QUESTIONS_PER_REPORT } from "@/backend/agent/ask";
import { DEFAULT_LIMITS, RunBudget } from "@/backend/agent/budget";
import { OpenRouterCaller, type ModelCaller } from "@/backend/agent/model";
import { modelOfRun } from "@/backend/agent/models";
import { TESTED_GENERATION, type Generation } from "@/backend/agent/generation";
import { ReportStore } from "@/backend/report/store";
import { ResearchRunner } from "@/backend/agent/runner";
import { getConfig } from "@/backend/config";
import { getDatabase } from "@/backend/db";
import { BrevoMailer, LogMailer, type Mailer } from "@/backend/auth/email";
import { UsageRecorder } from "@/backend/usage/recorder";

/**
 * What the API routes use: one runner per server process (it knows which runs
 * are being worked on), the database, and the model for "Ask about this report".
 * Tests replace it with fakes through setAppForTests().
 */
export interface AppServices {
  runner: ResearchRunner;
  db(): Promise<Client>;
  askModel(runId: string): Promise<ModelCaller>;
  /** Account settings: the invite code and each account's daily limits. */
  settings(): AppSettings;
  /** Sends password reset emails (Brevo, or the server log without a key). */
  mailer(): Mailer;
}

export interface AppSettings {
  inviteCode?: string;
  dailyRuns: number;
  dailyCostUsd: number;
  /** The app's own address, for links in emails. */
  appUrl: string;
}

/** Questions about a report are answered by the model that wrote it (the default for older runs). */
export async function askModelId(db: Client, runId: string): Promise<string> {
  return modelOfRun((await new ReportStore(db).getRun(runId))?.model);
}

/** ... with the temperature and token limit the report was written with. */
export async function askGeneration(db: Client, runId: string): Promise<Generation> {
  return (await new ReportStore(db).getRun(runId))?.generation ?? TESTED_GENERATION;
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
      return new OpenRouterCaller(askId, new UsageRecorder(db), budget, { ...getConfig(), OPENROUTER_MODEL: await askModelId(db, runId) }, await askGeneration(db, runId));
    },
    settings() {
      const config = getConfig();
      return { inviteCode: config.INVITE_CODE, dailyRuns: config.DAILY_RUN_LIMIT, dailyCostUsd: config.DAILY_COST_LIMIT_USD, appUrl: config.APP_URL };
    },
    mailer() {
      const config = getConfig();
      return config.BREVO_API_KEY && config.EMAIL_FROM ? new BrevoMailer({ apiKey: config.BREVO_API_KEY, from: config.EMAIL_FROM }) : new LogMailer();
    },
  };
}

// Kept on globalThis so the development server's reloads do not lose track of running runs.
const holder = globalThis as unknown as { __markaviApp?: AppServices };

export function getApp(): AppServices {
  holder.__markaviApp ??= realApp();
  return holder.__markaviApp;
}

/** Runs left "running" that this server is not working on are shown as interrupted (runner.view does it). */
export async function settleStuckRuns(runIds: string[]): Promise<void> {
  const { runner } = getApp();
  for (const id of runIds) {
    if (!runner.isActive(id)) await runner.view(id).catch(() => undefined);
  }
}

export function setAppForTests(app: AppServices | undefined): void {
  holder.__markaviApp = app;
}
