import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Client } from "@libsql/client";

/**
 * Read-only share links of a saved report, for someone without an account.
 * The token is 32 random bytes and is shown once, when the link is made; only
 * its hash is stored (like sessions and reset links). A link works until it
 * expires or its owner turns it off, and only while the report is still saved
 * and its account still exists. It gives the report and its sources, nothing
 * else: no other route accepts it.
 */

/** How long a link may work, in days. */
export const SHARE_DAYS = [1, 7, 30] as const;
export type ShareDays = (typeof SHARE_DAYS)[number];
/** Links that may be active for one report at a time. */
export const MAX_ACTIVE_SHARES = 10;

export interface ShareLink {
  id: string;
  createdAt: string;
  expiresAt: string;
}

/** A request the owner can fix (too many links, a duration not offered). */
export class ShareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShareError";
  }
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** A token as it may appear in a link: 43 characters of base64url. Anything else is not looked up. */
export const looksLikeToken = (token: string) => /^[A-Za-z0-9_-]{43}$/.test(token);

export class ShareStore {
  constructor(
    private readonly db: Client,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Makes a link for a saved report the caller owns (checked by the route). The token is returned only here. */
  async create(runId: string, userId: string, days: number): Promise<{ token: string; link: ShareLink }> {
    if (!(SHARE_DAYS as readonly number[]).includes(days)) throw new ShareError(`A link can work for ${SHARE_DAYS.join(", ")} days.`);
    const saved = await this.db.execute({ sql: `SELECT 1 FROM reports WHERE run_id = ?`, args: [runId] });
    if (!saved.rows[0]) throw new ShareError("Only a saved report can be shared.");
    if ((await this.list(runId, userId)).length >= MAX_ACTIVE_SHARES) {
      throw new ShareError(`A report can have at most ${MAX_ACTIVE_SHARES} active links. Turn one off first.`);
    }
    const token = randomBytes(32).toString("base64url");
    const now = this.now();
    const link = { id: randomUUID(), createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + days * 86_400_000).toISOString() };
    await this.db.execute({
      sql: `INSERT INTO shares (id, token_hash, run_id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`,
      args: [link.id, hashToken(token), runId, userId, link.createdAt, link.expiresAt],
    });
    return { token, link };
  }

  /** The report's links that still work, newest first. */
  async list(runId: string, userId: string): Promise<ShareLink[]> {
    const { rows } = await this.db.execute({
      sql: `SELECT id, created_at, expires_at FROM shares WHERE run_id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC`,
      args: [runId, userId, this.now().toISOString()],
    });
    return rows.map((r) => ({ id: String(r.id), createdAt: String(r.created_at), expiresAt: String(r.expires_at) }));
  }

  /** Turns a link off at once; false when the owner has no such link on this report. */
  async revoke(runId: string, userId: string, id: string): Promise<boolean> {
    const result = await this.db.execute({
      sql: `UPDATE shares SET revoked_at = ? WHERE id = ? AND run_id = ? AND user_id = ? AND revoked_at IS NULL`,
      args: [this.now().toISOString(), id, runId, userId],
    });
    return result.rowsAffected > 0;
  }

  /**
   * The run a token opens, or null for every reason it does not (unknown,
   * expired, turned off, report no longer saved, account gone): the caller
   * answers all of them the same way.
   */
  async open(token: string): Promise<{ runId: string; userId: string; expiresAt: string } | null> {
    if (!looksLikeToken(token)) return null;
    const { rows } = await this.db.execute({
      sql: `SELECT s.run_id, s.user_id, s.expires_at FROM shares s
            JOIN runs r ON r.id = s.run_id AND r.user_id = s.user_id
            JOIN users u ON u.id = s.user_id
            JOIN reports p ON p.run_id = s.run_id
            WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`,
      args: [hashToken(token), this.now().toISOString()],
    });
    const row = rows[0];
    return row ? { runId: String(row.run_id), userId: String(row.user_id), expiresAt: String(row.expires_at) } : null;
  }
}
