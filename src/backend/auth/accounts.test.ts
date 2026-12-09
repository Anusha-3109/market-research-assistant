import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { Accounts, AuthError, checkDailyLimits } from "@/backend/auth/accounts";
import { hashPassword, passwordProblems, verifyPassword } from "@/backend/auth/password";
import { openDatabase } from "@/backend/db";

const PASSWORD = "correct horse battery";
let db: Client;
let clock: Date;
const now = () => clock;

beforeEach(async () => {
  db = await openDatabase(":memory:");
  clock = new Date("2026-11-30T12:00:00Z");
});

async function failure(promise: Promise<unknown>): Promise<AuthError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AuthError) return error;
    throw error;
  }
  throw new Error("expected an AuthError");
}

async function addRun(id: string, userId: string | null) {
  await db.execute({
    sql: `INSERT INTO runs (id, mode, input_json, status, created_at, updated_at, user_id) VALUES (?, 'market', '{}', 'done', ?, ?, ?)`,
    args: [id, clock.toISOString(), clock.toISOString(), userId],
  });
}

describe("passwords", () => {
  it("are stored as scrypt hashes and checked", async () => {
    const stored = await hashPassword(PASSWORD);
    expect(stored).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(stored).not.toContain(PASSWORD);
    expect(await verifyPassword(PASSWORD, stored)).toBe(true);
    expect(await verifyPassword("correct horse batterY", stored)).toBe(false);
    expect(await verifyPassword(PASSWORD, "not-a-hash")).toBe(false);
    expect(await hashPassword(PASSWORD)).not.toBe(stored); // a new salt each time
  });

  it("must be long enough and not contain the email name", () => {
    expect(passwordProblems("short", "a@b.co")).toEqual(["Use a password of at least 12 characters."]);
    expect(passwordProblems("anusha-is-the-best", "anusha@example.com")).toEqual(["The password should not contain your email name."]);
    expect(passwordProblems("aaaaaaaaaaaaaa", "x@y.co")).toEqual(["The password should not repeat one character."]);
    expect(passwordProblems(PASSWORD, "owner@example.com")).toEqual([]);
  });
});

describe("sign up", () => {
  it("without an invite code, allows only the first account, which takes over the earlier runs", async () => {
    const accounts = new Accounts(db, { now });
    await addRun("run-before-accounts", null);
    const owner = await accounts.signUp(" Owner@Example.com ", PASSWORD, undefined);
    expect(owner.email).toBe("owner@example.com");
    const { rows } = await db.execute(`SELECT user_id FROM runs WHERE id = 'run-before-accounts'`);
    expect(rows[0].user_id).toBe(owner.id);
    expect((await failure(accounts.signUp("second@example.com", PASSWORD, undefined))).status).toBe(403);
  });

  it("with an invite code, the first account still needs none; later ones need the right code and take over no runs", async () => {
    const accounts = new Accounts(db, { inviteCode: "join-markavi-2026", now });
    await accounts.signUp("owner@example.com", PASSWORD, "");
    await addRun("run-unowned", null);
    expect((await failure(accounts.signUp("second@example.com", PASSWORD, "wrong"))).message).toMatch(/invite code is not right/);
    await accounts.signUp("second@example.com", PASSWORD, "join-markavi-2026");
    const { rows } = await db.execute(`SELECT user_id FROM runs WHERE id = 'run-unowned'`);
    expect(rows[0].user_id).toBeNull();
  });

  it("refuses a bad email, a weak password and an email that is taken", async () => {
    const accounts = new Accounts(db, { inviteCode: "code-1234", now });
    const bad = await failure(accounts.signUp("not-an-email", "short", "code-1234"));
    expect(bad.status).toBe(400);
    expect(bad.problems).toEqual(["Enter a valid email address.", "Use a password of at least 12 characters."]);
    await accounts.signUp("owner@example.com", PASSWORD, "code-1234");
    expect((await failure(accounts.signUp("OWNER@example.com", PASSWORD, "code-1234"))).status).toBe(409);
  });
});

describe("sign in", () => {
  it("accepts the right password and refuses a wrong one or an unknown email with the same message", async () => {
    const accounts = new Accounts(db, { now });
    const owner = await accounts.signUp("owner@example.com", PASSWORD, undefined);
    expect((await accounts.signIn("OWNER@example.com", PASSWORD, "1.2.3.4")).id).toBe(owner.id);
    const wrong = await failure(accounts.signIn("owner@example.com", "wrong password!", "1.2.3.4"));
    const unknown = await failure(accounts.signIn("nobody@example.com", PASSWORD, "1.2.3.4"));
    expect(wrong.status).toBe(401);
    expect(unknown.message).toBe(wrong.message);
  });

  it("makes you wait after 5 wrong tries, longer each time, only for that address and email", async () => {
    const accounts = new Accounts(db, { now });
    await accounts.signUp("owner@example.com", PASSWORD, undefined);
    for (let i = 0; i < 5; i++) expect((await failure(accounts.signIn("owner@example.com", "wrong password!", "1.2.3.4"))).status).toBe(401);
    expect((await failure(accounts.signIn("owner@example.com", "wrong password!", "1.2.3.4"))).status).toBe(401); // 6th: sets a 30 s wait
    const locked = await failure(accounts.signIn("owner@example.com", PASSWORD, "1.2.3.4"));
    expect(locked.status).toBe(429);
    expect(locked.message).toMatch(/30 seconds/);
    // Someone else's address is not locked out by these tries.
    expect((await accounts.signIn("owner@example.com", PASSWORD, "5.6.7.8")).email).toBe("owner@example.com");

    clock = new Date(clock.getTime() + 31_000);
    expect((await failure(accounts.signIn("owner@example.com", "wrong password!", "1.2.3.4"))).status).toBe(401); // 7th: 60 s
    expect((await failure(accounts.signIn("owner@example.com", PASSWORD, "1.2.3.4"))).message).toMatch(/60 seconds/);

    clock = new Date(clock.getTime() + 61_000);
    await accounts.signIn("owner@example.com", PASSWORD, "1.2.3.4"); // right password: the count starts again
    expect((await db.execute(`SELECT COUNT(*) AS n FROM sign_in_attempts`)).rows[0].n).toBe(0);
  });
});

describe("sessions", () => {
  it("store only a hash of the token, and end after 30 days", async () => {
    const accounts = new Accounts(db, { now });
    const owner = await accounts.signUp("owner@example.com", PASSWORD, undefined);
    const { token } = await accounts.createSession(owner.id);
    const stored = await db.execute(`SELECT token_hash FROM sessions`);
    expect(stored.rows[0].token_hash).not.toBe(token);
    expect((await accounts.userForSession(token))?.id).toBe(owner.id);
    expect(await accounts.userForSession("made-up")).toBeNull();
    expect(await accounts.userForSession(null)).toBeNull();

    clock = new Date(clock.getTime() + 31 * 86_400_000);
    expect(await accounts.userForSession(token)).toBeNull();
    expect((await db.execute(`SELECT COUNT(*) AS n FROM sessions`)).rows[0].n).toBe(0);
  });

  it("sign out everywhere keeps only the device in use; a password change does the same", async () => {
    const accounts = new Accounts(db, { now });
    const owner = await accounts.signUp("owner@example.com", PASSWORD, undefined);
    const laptop = (await accounts.createSession(owner.id)).token;
    const phone = (await accounts.createSession(owner.id)).token;
    expect(await accounts.sessionCount(owner.id)).toBe(2);

    expect((await failure(accounts.changePassword(owner.id, owner.email, "wrong password!", "a new passphrase", laptop))).status).toBe(403);
    await accounts.changePassword(owner.id, owner.email, PASSWORD, "a new passphrase", laptop);
    expect(await accounts.userForSession(laptop)).not.toBeNull();
    expect(await accounts.userForSession(phone)).toBeNull();
    await accounts.signIn("owner@example.com", "a new passphrase", "1.2.3.4");

    await accounts.signOutEverywhere(owner.id);
    expect(await accounts.userForSession(laptop)).toBeNull();
  });
});

describe("delete account", () => {
  it("needs the password, and deletes the account's runs, reports, questions and sessions but nobody else's", async () => {
    const accounts = new Accounts(db, { inviteCode: "code-1234", now });
    const owner = await accounts.signUp("owner@example.com", PASSWORD, "code-1234");
    const other = await accounts.signUp("someone@example.com", "a different passphrase", "code-1234");
    await accounts.createSession(owner.id);
    await addRun("run-mine", owner.id);
    await addRun("run-theirs", other.id);
    await db.execute(`INSERT INTO questions (id, run_id, question, answer_json, created_at) VALUES ('q1', 'run-mine', 'x', '{}', 'now'), ('q2', 'run-theirs', 'x', '{}', 'now')`);

    expect((await failure(accounts.deleteAccount(owner.id, "wrong password!"))).status).toBe(403);
    await accounts.deleteAccount(owner.id, PASSWORD);

    const left = async (sql: string) => (await db.execute(sql)).rows.map((r) => Object.values(r)[0]);
    expect(await left(`SELECT id FROM runs`)).toEqual(["run-theirs"]);
    expect(await left(`SELECT id FROM questions`)).toEqual(["q2"]);
    expect(await left(`SELECT email FROM users`)).toEqual(["someone@example.com"]);
    expect(await accounts.sessionCount(owner.id)).toBe(0);
  });
});

describe("daily limits", () => {
  it("count today's runs and model cost, including questions about a report", async () => {
    const accounts = new Accounts(db, { now });
    const owner = await accounts.signUp("owner@example.com", PASSWORD, undefined);
    await addRun("run-1", owner.id);
    const usage = (id: string, runId: string, cost: number, at = clock.toISOString()) =>
      db.execute({
        sql: `INSERT INTO usage_events (id, run_id, step, kind, provider, cost_usd, cost_source, latency_ms, status, created_at) VALUES (?, ?, 'x', 'model', 'openrouter', ?, 'reported', 1, 'ok', ?)`,
        args: [id, runId, cost, at],
      });
    await usage("u1", "run-1", 0.2);
    await usage("u2", "ask:run-1", 0.05);
    await usage("u3", "run-1", 5, "2026-11-29T12:00:00Z"); // yesterday
    await usage("u4", "run-someone-else", 5);
    const today = await accounts.usageToday(owner.id);
    expect(today.runs).toBe(1);
    expect(today.costUsd).toBeCloseTo(0.25);

    await checkDailyLimits(accounts, owner.id, { runs: 2, costUsd: 1 });
    expect((await failure(checkDailyLimits(accounts, owner.id, { runs: 1, costUsd: 1 }))).status).toBe(429);
    await checkDailyLimits(accounts, owner.id, { runs: 1, costUsd: 1 }, { runs: false }); // a question needs only the cost limit
    expect((await failure(checkDailyLimits(accounts, owner.id, { runs: 5, costUsd: 0.25 }))).message).toMatch(/\$0\.25/);
  });
});

describe("daily limits and runs from before the account", () => {
  it("do not count the runs and costs the first account took over", async () => {
    const accounts = new Accounts(db, { now });
    await addRun("run-early", null);
    await db.execute({
      sql: `INSERT INTO usage_events (id, run_id, step, kind, provider, cost_usd, cost_source, latency_ms, status, created_at) VALUES ('u0', 'run-early', 'x', 'model', 'openrouter', 3, 'reported', 1, 'ok', ?)`,
      args: [clock.toISOString()],
    });
    clock = new Date(clock.getTime() + 60_000); // the account is created a minute later
    const owner = await accounts.signUp("owner@example.com", PASSWORD, undefined);
    expect((await accounts.usageToday(owner.id))).toEqual({ runs: 0, costUsd: 0 });
    await addRun("run-mine", owner.id);
    expect((await accounts.usageToday(owner.id)).runs).toBe(1);
  });
});

describe("reset links", () => {
  it("expire after 30 minutes", async () => {
    const accounts = new Accounts(db, { now });
    await accounts.signUp("owner@example.com", PASSWORD, undefined);
    const reset = await accounts.requestPasswordReset("owner@example.com", "1.2.3.4");
    expect(reset?.email).toBe("owner@example.com");
    const stored = await db.execute(`SELECT token_hash FROM password_resets`);
    expect(stored.rows[0].token_hash).not.toBe(reset!.token); // only a hash is kept
    clock = new Date(clock.getTime() + 31 * 60_000);
    expect((await failure(accounts.resetPasswordWithToken(reset!.token, "a brand new passphrase"))).message).toMatch(/not valid any more/);
  });

  it("are limited per address too, across emails", async () => {
    const accounts = new Accounts(db, { now });
    for (let i = 0; i < 10; i++) expect(await accounts.requestPasswordReset(`person${i}@example.com`, "1.2.3.4")).toBeNull();
    expect((await failure(accounts.requestPasswordReset("person99@example.com", "1.2.3.4"))).status).toBe(429);
    expect(await accounts.requestPasswordReset("person99@example.com", "5.6.7.8")).toBeNull(); // another address
    clock = new Date(clock.getTime() + 61 * 60_000);
    expect(await accounts.requestPasswordReset("person99@example.com", "1.2.3.4")).toBeNull(); // an hour later
  });

  it("a used link ends the account's other links too", async () => {
    const accounts = new Accounts(db, { now });
    await accounts.signUp("owner@example.com", PASSWORD, undefined);
    const first = await accounts.requestPasswordReset("owner@example.com", "1.2.3.4");
    const second = await accounts.requestPasswordReset("owner@example.com", "1.2.3.4");
    await accounts.resetPasswordWithToken(second!.token, "a brand new passphrase");
    expect((await failure(accounts.resetPasswordWithToken(first!.token, "yet another passphrase"))).status).toBe(400);
  });
});

describe("owner's password reset", () => {
  it("sets a new password and signs out every device", async () => {
    const accounts = new Accounts(db, { now });
    const owner = await accounts.signUp("owner@example.com", PASSWORD, undefined);
    const { token } = await accounts.createSession(owner.id);
    await accounts.resetPassword("owner@example.com", "a fresh passphrase");
    expect(await accounts.userForSession(token)).toBeNull();
    await accounts.signIn("owner@example.com", "a fresh passphrase", "local");
    expect((await failure(accounts.resetPassword("nobody@example.com", "a fresh passphrase"))).message).toMatch(/no account/);
  });
});
