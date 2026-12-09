import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Client } from "@libsql/client";
import { limitNotice } from "@/backend/auth/limits";
import { hashPassword, passwordProblems, verifyPassword } from "@/backend/auth/password";

/**
 * Accounts and sessions, kept in the app's database.
 *
 * - A session is a random 256-bit token in an HTTP-only cookie; the database
 *   stores only its SHA-256 hash, so a copy of the database cannot be used to
 *   sign in.
 * - Wrong passwords are limited per IP address and email together, with a
 *   growing wait, so nobody can lock another person out by guessing.
 * - Each run belongs to one account; deleting an account deletes its data.
 */

export const SESSION_DAYS = 30;
export const RESET_MINUTES = 30;
const RESETS_PER_EMAIL_PER_HOUR = 3;
const RESETS_PER_IP_PER_HOUR = 10;
const FREE_TRIES = 5;
const FIRST_WAIT_MS = 30_000;
const MAX_WAIT_MS = 15 * 60_000;

export interface User {
  id: string;
  email: string;
  createdAt: string;
}

export class AuthError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 401 | 403 | 404 | 409 | 429 = 400,
    public readonly problems: string[] = [],
  ) {
    super(message);
    this.name = "AuthError";
  }
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function normaliseEmail(raw: unknown): string {
  return String(raw ?? "").trim().toLowerCase();
}

function emailProblem(email: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) return "Enter a valid email address.";
  return null;
}

/** Constant-time comparison of the invite code. */
function sameCode(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export class Accounts {
  constructor(
    private readonly db: Client,
    private readonly options: { inviteCode?: string; now?: () => Date } = {},
  ) {}

  private now() {
    return this.options.now?.() ?? new Date();
  }

  private async countUsers(): Promise<number> {
    const { rows } = await this.db.execute(`SELECT COUNT(*) AS n FROM users`);
    return Number(rows[0]?.n ?? 0);
  }

  /**
   * Creates an account. With an invite code set, the code is needed. Without
   * one, only the first account can be created (the owner's); it also takes
   * over the runs made before accounts existed.
   */
  async signUp(rawEmail: unknown, rawPassword: unknown, rawInvite: unknown): Promise<User> {
    const email = normaliseEmail(rawEmail);
    const password = String(rawPassword ?? "");
    const problems = [emailProblem(email), ...passwordProblems(password, email)].filter((p): p is string => Boolean(p));
    if (problems.length) throw new AuthError("Please check the form.", 400, problems);

    const first = (await this.countUsers()) === 0;
    const invite = this.options.inviteCode;
    // The first account (the owner's) needs no code; every later one needs the invite code, and without one set, none can be made.
    if (!first && !(invite && sameCode(String(rawInvite ?? ""), invite))) {
      throw new AuthError(invite ? "The invite code is not right." : "New accounts are closed. Ask the owner for an invite code.", 403);
    }
    const existing = await this.db.execute({ sql: `SELECT 1 FROM users WHERE email = ?`, args: [email] });
    if (existing.rows.length) throw new AuthError("An account with this email already exists. Sign in instead.", 409);

    const user: User = { id: randomUUID(), email, createdAt: this.now().toISOString() };
    await this.db.execute({
      sql: `INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)`,
      args: [user.id, user.email, await hashPassword(password), user.createdAt],
    });
    if (first) await this.db.execute({ sql: `UPDATE runs SET user_id = ? WHERE user_id IS NULL`, args: [user.id] });
    return user;
  }

  /** Checks email and password; limits wrong tries per IP address and email together. */
  async signIn(rawEmail: unknown, rawPassword: unknown, ip: string): Promise<User> {
    const email = normaliseEmail(rawEmail);
    const key = `${ip}|${email}`;
    const attempt = await this.db.execute({ sql: `SELECT failures, locked_until FROM sign_in_attempts WHERE key = ?`, args: [key] });
    const lockedUntil = attempt.rows[0]?.locked_until ? String(attempt.rows[0].locked_until) : null;
    if (lockedUntil && lockedUntil > this.now().toISOString()) {
      const seconds = Math.ceil((Date.parse(lockedUntil) - this.now().getTime()) / 1000);
      throw new AuthError(`Too many wrong tries. Try again in ${seconds} seconds.`, 429);
    }

    const { rows } = await this.db.execute({ sql: `SELECT id, email, password_hash, created_at FROM users WHERE email = ?`, args: [email] });
    const row = rows[0];
    // A password is always checked, also for an unknown email, so the answer time does not tell which emails exist.
    const ok = await verifyPassword(String(rawPassword ?? ""), row ? String(row.password_hash) : `scrypt$32768$8$1$${"A".repeat(22)}$${"A".repeat(86)}`);
    if (!row || !ok) {
      const failures = Number(attempt.rows[0]?.failures ?? 0) + 1;
      const wait = failures > FREE_TRIES ? Math.min(FIRST_WAIT_MS * 2 ** (failures - FREE_TRIES - 1), MAX_WAIT_MS) : 0;
      await this.db.execute({
        sql: `INSERT INTO sign_in_attempts (key, failures, locked_until, updated_at) VALUES (?, ?, ?, ?)
              ON CONFLICT (key) DO UPDATE SET failures = excluded.failures, locked_until = excluded.locked_until, updated_at = excluded.updated_at`,
        args: [key, failures, wait ? new Date(this.now().getTime() + wait).toISOString() : null, this.now().toISOString()],
      });
      throw new AuthError("The email or password is not right.", 401);
    }
    await this.db.execute({ sql: `DELETE FROM sign_in_attempts WHERE key = ?`, args: [key] });
    return { id: String(row.id), email: String(row.email), createdAt: String(row.created_at) };
  }

  /** Starts a session; returns the token for the cookie (only its hash is stored). */
  async createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(this.now().getTime() + SESSION_DAYS * 86_400_000);
    await this.db.execute({
      sql: `INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
      args: [hashToken(token), userId, this.now().toISOString(), expiresAt.toISOString()],
    });
    return { token, expiresAt };
  }

  /** The signed-in user for a session token, or null if it is unknown or expired. */
  async userForSession(token: string | null | undefined): Promise<User | null> {
    if (!token || token.length > 200) return null;
    const { rows } = await this.db.execute({
      sql: `SELECT u.id, u.email, u.created_at, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
      args: [hashToken(token)],
    });
    const row = rows[0];
    if (!row) return null;
    if (String(row.expires_at) <= this.now().toISOString()) {
      await this.signOut(token);
      return null;
    }
    return { id: String(row.id), email: String(row.email), createdAt: String(row.created_at) };
  }

  async signOut(token: string): Promise<void> {
    await this.db.execute({ sql: `DELETE FROM sessions WHERE token_hash = ?`, args: [hashToken(token)] });
  }

  /** Ends every session of the user, except the one given (the device in use). */
  async signOutEverywhere(userId: string, keepToken?: string): Promise<number> {
    const result = await this.db.execute({
      sql: `DELETE FROM sessions WHERE user_id = ? AND token_hash != ?`,
      args: [userId, keepToken ? hashToken(keepToken) : ""],
    });
    return result.rowsAffected;
  }

  async sessionCount(userId: string): Promise<number> {
    const { rows } = await this.db.execute({ sql: `SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND expires_at > ?`, args: [userId, this.now().toISOString()] });
    return Number(rows[0]?.n ?? 0);
  }

  /** The account's settings: the model for new runs, the language, and how Ask answers (null: not chosen yet). */
  async settings(userId: string): Promise<{ model: string | null; language: string | null; tone: string | null; length: string | null; temperature: number | null; maxTokens: number | null }> {
    const { rows } = await this.db.execute({ sql: `SELECT model, language, answer_tone, answer_length, temperature, max_tokens FROM users WHERE id = ?`, args: [userId] });
    const row = rows[0];
    const text = (v: unknown) => (v == null ? null : String(v));
    const num = (v: unknown) => (v == null ? null : Number(v));
    return { model: text(row?.model), language: text(row?.language), tone: text(row?.answer_tone), length: text(row?.answer_length), temperature: num(row?.temperature), maxTokens: num(row?.max_tokens) };
  }

  /** Saves settings; values are checked by the caller (the API route) against what is offered. */
  async updateSettings(userId: string, changes: { model?: string; language?: string; tone?: string; length?: string; temperature?: number; maxTokens?: number | null }): Promise<void> {
    if (changes.model !== undefined) await this.db.execute({ sql: `UPDATE users SET model = ? WHERE id = ?`, args: [changes.model, userId] });
    if (changes.language !== undefined) await this.db.execute({ sql: `UPDATE users SET language = ? WHERE id = ?`, args: [changes.language, userId] });
    if (changes.tone !== undefined) await this.db.execute({ sql: `UPDATE users SET answer_tone = ? WHERE id = ?`, args: [changes.tone, userId] });
    if (changes.length !== undefined) await this.db.execute({ sql: `UPDATE users SET answer_length = ? WHERE id = ?`, args: [changes.length, userId] });
    if (changes.temperature !== undefined) await this.db.execute({ sql: `UPDATE users SET temperature = ? WHERE id = ?`, args: [changes.temperature, userId] });
    if (changes.maxTokens !== undefined) await this.db.execute({ sql: `UPDATE users SET max_tokens = ? WHERE id = ?`, args: [changes.maxTokens, userId] });
  }

  /** The owner is the first account (created without an invite code); only the owner sees the admin numbers. */
  async isOwner(userId: string): Promise<boolean> {
    const { rows } = await this.db.execute(`SELECT id FROM users ORDER BY created_at, rowid LIMIT 1`);
    return rows[0]?.id === userId;
  }

  private async checkPassword(userId: string, password: unknown): Promise<void> {
    const { rows } = await this.db.execute({ sql: `SELECT password_hash FROM users WHERE id = ?`, args: [userId] });
    if (!rows[0] || !(await verifyPassword(String(password ?? ""), String(rows[0].password_hash)))) {
      throw new AuthError("Your current password is not right.", 403);
    }
  }

  /** Changes the password and signs out every other device. */
  async changePassword(userId: string, email: string, current: unknown, next: unknown, keepToken: string): Promise<void> {
    await this.checkPassword(userId, current);
    const password = String(next ?? "");
    const problems = passwordProblems(password, email);
    if (problems.length) throw new AuthError("Please check the new password.", 400, problems);
    await this.db.execute({ sql: `UPDATE users SET password_hash = ? WHERE id = ?`, args: [await hashPassword(password), userId] });
    await this.signOutEverywhere(userId, keepToken);
  }

  /** Sets a new password without the old one: for the owner's reset script only. Ends all sessions. */
  async resetPassword(rawEmail: unknown, next: string): Promise<void> {
    const email = normaliseEmail(rawEmail);
    const problems = passwordProblems(next, email);
    if (problems.length) throw new AuthError("Please check the new password.", 400, problems);
    const result = await this.db.execute({ sql: `UPDATE users SET password_hash = ? WHERE email = ?`, args: [await hashPassword(next), email] });
    if (result.rowsAffected === 0) throw new AuthError(`There is no account for ${email}.`, 400);
    const { rows } = await this.db.execute({ sql: `SELECT id FROM users WHERE email = ?`, args: [email] });
    await this.signOutEverywhere(String(rows[0].id));
  }

  /**
   * "Forgot password": records the request (limited per email and per address,
   * whether or not the account exists) and, when the account exists, makes a
   * one-time reset token. Returns null for an unknown email; the caller answers
   * the same either way.
   */
  async requestPasswordReset(rawEmail: unknown, ip: string): Promise<{ email: string; token: string } | null> {
    const email = normaliseEmail(rawEmail);
    if (emailProblem(email)) throw new AuthError("Enter a valid email address.", 400);
    const now = this.now();
    const hourAgo = new Date(now.getTime() - 3_600_000).toISOString();
    await this.db.execute({ sql: `DELETE FROM reset_requests WHERE created_at < ?`, args: [new Date(now.getTime() - 86_400_000).toISOString()] });
    const counts = await this.db.execute({
      sql: `SELECT SUM(email = ?) AS by_email, SUM(ip = ?) AS by_ip FROM reset_requests WHERE created_at >= ?`,
      args: [email, ip, hourAgo],
    });
    if (Number(counts.rows[0]?.by_email ?? 0) >= RESETS_PER_EMAIL_PER_HOUR || Number(counts.rows[0]?.by_ip ?? 0) >= RESETS_PER_IP_PER_HOUR) {
      throw new AuthError("Too many reset requests. Please wait an hour, then try again.", 429);
    }
    await this.db.execute({ sql: `INSERT INTO reset_requests (email, ip, created_at) VALUES (?, ?, ?)`, args: [email, ip, now.toISOString()] });

    const { rows } = await this.db.execute({ sql: `SELECT id FROM users WHERE email = ?`, args: [email] });
    if (!rows[0]) return null;
    const token = randomBytes(32).toString("base64url");
    await this.db.execute({
      sql: `INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
      args: [hashToken(token), String(rows[0].id), now.toISOString(), new Date(now.getTime() + RESET_MINUTES * 60_000).toISOString()],
    });
    return { email, token };
  }

  /**
   * Sets a new password with a reset token. The token works once and only
   * until it expires; every other reset link of the account stops working,
   * and every device is signed out.
   */
  async resetPasswordWithToken(rawToken: unknown, next: unknown): Promise<User> {
    const token = String(rawToken ?? "");
    const invalid = new AuthError("This reset link is not valid any more. Ask for a new one.", 400);
    if (!token || token.length > 200) throw invalid;
    const { rows } = await this.db.execute({
      sql: `SELECT r.user_id, r.expires_at, r.used_at, u.email, u.created_at FROM password_resets r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ?`,
      args: [hashToken(token)],
    });
    const row = rows[0];
    if (!row || row.used_at || String(row.expires_at) <= this.now().toISOString()) throw invalid;
    const user: User = { id: String(row.user_id), email: String(row.email), createdAt: String(row.created_at) };
    const password = String(next ?? "");
    const problems = passwordProblems(password, user.email);
    if (problems.length) throw new AuthError("Please check the new password.", 400, problems);
    // Marked used first, and only if still unused, so two clicks at once cannot both set a password.
    const claimed = await this.db.execute({
      sql: `UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL`,
      args: [this.now().toISOString(), hashToken(token)],
    });
    if (claimed.rowsAffected === 0) throw invalid;
    await this.db.batch(
      [
        { sql: `UPDATE users SET password_hash = ? WHERE id = ?`, args: [await hashPassword(password), user.id] },
        { sql: `UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL`, args: [this.now().toISOString(), user.id] },
        { sql: `DELETE FROM sessions WHERE user_id = ?`, args: [user.id] },
      ],
      "write",
    );
    return user;
  }

  /** Deletes the account and everything that belongs to it. Needs the password. */
  async deleteAccount(userId: string, password: unknown): Promise<void> {
    await this.checkPassword(userId, password);
    const runs = `SELECT id FROM runs WHERE user_id = ?`;
    await this.db.batch(
      [
        { sql: `DELETE FROM shares WHERE user_id = ? OR run_id IN (${runs})`, args: [userId, userId] },
        { sql: `DELETE FROM notes WHERE user_id = ? OR run_id IN (${runs})`, args: [userId, userId] },
        { sql: `DELETE FROM ratings WHERE user_id = ? OR run_id IN (${runs})`, args: [userId, userId] },
        { sql: `DELETE FROM questions WHERE run_id IN (${runs})`, args: [userId] },
        { sql: `DELETE FROM sources WHERE run_id IN (${runs})`, args: [userId] },
        { sql: `DELETE FROM reports WHERE run_id IN (${runs})`, args: [userId] },
        { sql: `DELETE FROM run_controls WHERE run_id IN (${runs})`, args: [userId] },
        { sql: `DELETE FROM run_stages WHERE run_id IN (${runs})`, args: [userId] },
        { sql: `DELETE FROM usage_events WHERE run_id IN (${runs}) OR run_id IN (SELECT 'ask:' || id FROM runs WHERE user_id = ?)`, args: [userId, userId] },
        { sql: `DELETE FROM runs WHERE user_id = ?`, args: [userId] },
        { sql: `DELETE FROM sessions WHERE user_id = ?`, args: [userId] },
        { sql: `DELETE FROM password_resets WHERE user_id = ?`, args: [userId] },
        { sql: `DELETE FROM users WHERE id = ?`, args: [userId] },
      ],
      "write",
    );
  }

  /**
   * Today's use: runs started and model cost (research and questions), for the
   * daily limits. Only what the account itself started counts: runs made before
   * the account existed (taken over by the first account) do not.
   */
  async usageToday(userId: string): Promise<{ runs: number; costUsd: number }> {
    const day = this.now().toISOString().slice(0, 10);
    const since = `(SELECT created_at FROM users WHERE id = ?)`;
    const runs = await this.db.execute({
      sql: `SELECT COUNT(*) AS n FROM runs WHERE user_id = ? AND substr(created_at, 1, 10) = ? AND created_at >= ${since}`,
      args: [userId, day, userId],
    });
    const cost = await this.db.execute({
      sql: `SELECT COALESCE(SUM(cost_usd), 0) AS c FROM usage_events
            WHERE kind = 'model' AND substr(created_at, 1, 10) = ? AND created_at >= ${since}
              AND (run_id IN (SELECT id FROM runs WHERE user_id = ?) OR run_id IN (SELECT 'ask:' || id FROM runs WHERE user_id = ?))`,
      args: [day, userId, userId, userId],
    });
    return { runs: Number(runs.rows[0]?.n ?? 0), costUsd: Number(cost.rows[0]?.c ?? 0) };
  }
}

/** Refuses a new run (or, with runs: false, a question) when the account has reached today's limits. */
export async function checkDailyLimits(
  accounts: Accounts,
  userId: string,
  limits: { runs: number; costUsd: number },
  what: { runs: boolean } = { runs: true },
  now: () => Date = () => new Date(),
): Promise<void> {
  const notice = limitNotice(await accounts.usageToday(userId), limits, now(), what);
  if (notice) throw new AuthError(`${notice.title} ${notice.detail}`, 429);
}
