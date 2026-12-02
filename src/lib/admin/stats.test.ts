import { describe, expect, it } from "vitest";
import { adminStats } from "@/lib/admin/stats";
import { Accounts } from "@/lib/auth/accounts";
import { openDatabase } from "@/lib/db";

const NOW = new Date("2026-12-02T12:00:00Z");

async function setup() {
  const db = await openDatabase(":memory:");
  const accounts = new Accounts(db, { inviteCode: "join", now: () => new Date("2026-11-20T10:00:00Z") });
  const owner = await accounts.signUp("owner@example.com", "correct horse battery", undefined);
  const other = await accounts.signUp("other@example.com", "blue kettle morning walk", "join");
  await new Accounts(db, { inviteCode: "join" }).signUp("third@example.com", "quiet garden river stone", "join");
  let n = 0;
  const run = async (id: string, userId: string | null, status: string, day: string) =>
    db.execute({ sql: `INSERT INTO runs (id, mode, input_json, status, created_at, updated_at, user_id) VALUES (?, 'market', '{}', ?, ?, ?, ?)`, args: [id, status, `${day}T09:00:00Z`, `${day}T09:00:00Z`, userId] });
  const cost = async (runId: string, day: string, usd: number) =>
    db.execute({ sql: `INSERT INTO usage_events (id, run_id, step, kind, provider, cost_usd, cost_source, latency_ms, status, created_at) VALUES (?, ?, 'x', 'model', 'openrouter', ?, 'reported', 1, 'ok', ?)`, args: [`u${n++}`, runId, usd, `${day}T10:00:00Z`] });
  return { db, accounts, owner, other, run, cost };
}

describe("the owner's dashboard", () => {
  it("counts today's cost and answers, the week's saved reports and active accounts", async () => {
    const { db, owner, other, run, cost } = await setup();
    await run("r-today", owner.id, "done", "2026-12-02");
    await run("r-other", other.id, "waiting_review", "2026-12-02");
    await run("r-week", owner.id, "stopped", "2026-11-28");
    await run("r-old", other.id, "done", "2026-11-20"); // older than 7 days
    await run("r-script", null, "done", "2026-12-02"); // an evaluation run: costs count, answers do not
    await db.execute(`INSERT INTO reports (run_id, schema_version, report_json, created_at, updated_at) VALUES ('r-today', 1, '{}', '2026-12-02T09:30:00Z', '2026-12-02T09:30:00Z')`);
    await db.execute(`INSERT INTO questions (id, run_id, question, answer_json, created_at) VALUES ('q1', 'r-today', 'Prices?', '{}', '2026-12-02T11:00:00Z')`);
    await cost("r-today", "2026-12-02", 0.06);
    await cost("r-script", "2026-12-02", 0.05);
    await cost("r-week", "2026-11-28", 0.5);
    await cost("r-old", "2026-11-20", 9);

    const s = await adminStats(db, NOW);
    expect(s.costToday).toBe(0.11);
    expect(s.cost7Days).toBe(0.61);
    expect(s.runsToday).toBe(2);
    expect(s.questionsToday).toBe(1);
    expect(s.finishedRuns7Days).toBe(2); // r-today (done) and r-week (stopped); r-other is still waiting
    expect(s.savedReports7Days).toBe(1);
    expect(s.activeAccounts7Days).toBe(2);
    expect(s.accounts).toBe(3);
  });

  it("always covers the last 7 days, oldest first, with $0 for days without use", async () => {
    const { db } = await setup();
    const s = await adminStats(db, NOW);
    expect(s.perDay.map((d) => d.day)).toEqual(["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]);
    expect(s.perDay.every((d) => d.costUsd === 0)).toBe(true);
    expect(s.costToday).toBe(0);
  });

  it("knows the owner: the first account, and no other", async () => {
    const { accounts, owner, other } = await setup();
    expect(await accounts.isOwner(owner.id)).toBe(true);
    expect(await accounts.isOwner(other.id)).toBe(false);
  });

  it("keeps each account's model, language and answer style", async () => {
    const { accounts, owner, other } = await setup();
    expect(await accounts.settings(owner.id)).toEqual({ model: null, language: null, tone: null, length: null, temperature: null, maxTokens: null });
    await accounts.updateSettings(owner.id, { model: "openai/gpt-4o-mini", language: "de", tone: "formal" });
    expect(await accounts.settings(owner.id)).toEqual({ model: "openai/gpt-4o-mini", language: "de", tone: "formal", length: null, temperature: null, maxTokens: null });
    expect(await accounts.settings(other.id)).toEqual({ model: null, language: null, tone: null, length: null, temperature: null, maxTokens: null });
  });
});
