import type { Client } from "@libsql/client";

/**
 * Ratings: thumbs up or down under each Ask answer and under a saved report.
 * One rating per account, run and target ("report" or the answer's ID); rating
 * again replaces it, and taking it back removes it. A thumbs down may keep
 * reasons and a comment. Each rating keeps the model, temperature, token limit,
 * tone and length, so the owner can compare them (Settings, Admin).
 *
 * When an account's recent ratings keep saying answers are too long (or too
 * short), the Ask panel suggests the Length setting that fits (feedbackHint).
 * Repeated reasons also add fixed tips to that account's Ask prompt (learning.ts).
 */

export const ANSWER_REASONS = ["wrong_facts", "missing_sources", "off_topic", "too_long", "too_short", "other"] as const;
export const REPORT_REASONS = ["wrong_company", "missed_company", "wrong_figure", "missing_prices", "other"] as const;
export const ALL_REASONS = [...new Set([...ANSWER_REASONS, ...REPORT_REASONS])] as const;
export type Reason = (typeof ALL_REASONS)[number];

export const COMMENT_LIMIT = 500;
/** A hint is shown when a reason is given in at least REPEATS of the account's last RECENT answer ratings. */
export const RECENT = 10;
export const REPEATS = 2;
const DAY_MS = 86_400_000;

export interface Rating {
  target: string;
  rating: "up" | "down";
  reasons: Reason[];
  comment: string | null;
}

/** What the rated text was written with (saved with the rating). */
export interface RatingContext {
  model: string | null;
  tone: string | null;
  length: string | null;
  temperature: number | null;
  maxTokens: number | null;
  /** What Ask had learned when it wrote the answer (null for a report). */
  learned?: readonly string[] | null;
}

/** Thrown for a rating that does not fit what is rated (e.g. a report reason on an answer). */
export class RatingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RatingError";
  }
}

export function reasonsFor(target: string): readonly Reason[] {
  return target === "report" ? REPORT_REASONS : ANSWER_REASONS;
}

/** Saves a rating, or removes it when `rating` is null. Reasons and a comment are kept only with a thumbs down. */
export async function saveRating(
  db: Client,
  input: { userId: string; runId: string; target: string; rating: "up" | "down" | null; reasons?: string[]; comment?: string | null; context: RatingContext },
  now: Date = new Date(),
): Promise<void> {
  const { userId, runId, target, rating, context } = input;
  if (rating === null) {
    await db.execute({ sql: `DELETE FROM ratings WHERE user_id = ? AND run_id = ? AND target = ?`, args: [userId, runId, target] });
    return;
  }
  const allowed = reasonsFor(target);
  const reasons = rating === "down" ? [...new Set(input.reasons ?? [])] : [];
  const wrong = reasons.find((r) => !(allowed as readonly string[]).includes(r));
  if (wrong) throw new RatingError(`"${wrong}" is not a reason for this ${target === "report" ? "report" : "answer"}.`);
  const comment = rating === "down" ? (input.comment ?? "").trim().slice(0, COMMENT_LIMIT) || null : null;
  const at = now.toISOString();
  await db.execute({
    sql: `INSERT INTO ratings (user_id, run_id, target, rating, reasons_json, comment, model, tone, answer_length, temperature, max_tokens, learned_json, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (user_id, run_id, target) DO UPDATE SET rating = excluded.rating, reasons_json = excluded.reasons_json,
            comment = excluded.comment, model = excluded.model, tone = excluded.tone, answer_length = excluded.answer_length,
            temperature = excluded.temperature, max_tokens = excluded.max_tokens, learned_json = excluded.learned_json, updated_at = excluded.updated_at`,
    args: [userId, runId, target, rating === "up" ? 1 : 0, JSON.stringify(reasons), comment, context.model, context.tone, context.length, context.temperature, context.maxTokens, context.learned == null ? null : JSON.stringify(context.learned), at, at],
  });
}

/** This account's ratings for one run. */
export async function listRatings(db: Client, userId: string, runId: string): Promise<Rating[]> {
  const { rows } = await db.execute({ sql: `SELECT target, rating, reasons_json, comment FROM ratings WHERE user_id = ? AND run_id = ?`, args: [userId, runId] });
  return rows.map((r) => ({
    target: String(r.target),
    rating: Number(r.rating) === 1 ? "up" : "down",
    reasons: JSON.parse(String(r.reasons_json)) as Reason[],
    comment: r.comment == null ? null : String(r.comment),
  }));
}

/**
 * The Length setting to suggest, from the account's last RECENT answer ratings:
 * "short" when "too long" came up REPEATS times (and Short is not chosen yet),
 * "detailed" for "too short"; null otherwise, or when both came up equally.
 * Ratings from before the account's "Forget what was learned" do not count.
 */
export async function feedbackHint(db: Client, userId: string, currentLength: string): Promise<"short" | "detailed" | null> {
  const { rows } = await db.execute({
    sql: `SELECT reasons_json FROM ratings WHERE user_id = ? AND target != 'report' AND (updated_at > COALESCE((SELECT lessons_from FROM users WHERE id = ?), '')) ORDER BY updated_at DESC, rowid DESC LIMIT ?`,
    args: [userId, userId, RECENT],
  });
  const count = (reason: string) => rows.filter((r) => (JSON.parse(String(r.reasons_json)) as string[]).includes(reason)).length;
  const long = count("too_long");
  const short = count("too_short");
  if (long >= REPEATS && long > short && currentLength !== "short") return "short";
  if (short >= REPEATS && short > long && currentLength !== "detailed") return "detailed";
  return null;
}

export interface FeedbackStats {
  ratings: number;
  up: number;
  answersRated: number;
  reportsRated: number;
  /** Ask answers given and reports saved in the same 7 days, by accounts. */
  rateable: number;
  topReason: { reason: Reason; count: number; downs: number } | null;
  /** Ask answer ratings, split by whether Ask had learned something for that account when it answered. */
  learning: { withLessons: { ratings: number; up: number }; without: { ratings: number; up: number } };
  /** The newest comments, as the user typed them (shown as plain text). */
  comments: { comment: string; subject: string; model: string | null; tone: string | null; length: string | null; at: string }[];
}

/** The Feedback section of Settings, Admin: every account, the last 7 days (UTC). */
export async function feedbackStats(db: Client, now: Date = new Date()): Promise<FeedbackStats> {
  const since = new Date(now.getTime() - 6 * DAY_MS).toISOString().slice(0, 10);
  const { rows } = await db.execute({
    sql: `SELECT g.target, g.rating, g.reasons_json, g.comment, g.model, g.tone, g.answer_length, g.learned_json, g.updated_at, r.input_json
          FROM ratings g LEFT JOIN runs r ON r.id = g.run_id WHERE substr(g.updated_at, 1, 10) >= ? ORDER BY g.updated_at DESC, g.rowid DESC`,
    args: [since],
  });
  const one = async (sql: string) => Number((await db.execute({ sql, args: [since] })).rows[0]?.n ?? 0);
  const rateable =
    (await one(`SELECT COUNT(*) AS n FROM questions q JOIN runs r ON r.id = q.run_id WHERE r.user_id IS NOT NULL AND substr(q.created_at, 1, 10) >= ?`)) +
    (await one(`SELECT COUNT(*) AS n FROM reports p JOIN runs r ON r.id = p.run_id WHERE r.user_id IS NOT NULL AND substr(p.created_at, 1, 10) >= ?`));

  const downs = rows.filter((r) => Number(r.rating) === 0);
  const tally = new Map<Reason, number>();
  for (const r of downs) for (const reason of JSON.parse(String(r.reasons_json)) as Reason[]) tally.set(reason, (tally.get(reason) ?? 0) + 1);
  const top = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
  const subject = (json: unknown) => {
    try {
      return Object.values(JSON.parse(String(json)) as Record<string, string>).join(", ");
    } catch {
      return "";
    }
  };

  const answers = rows.filter((r) => r.target !== "report");
  const learned = (r: (typeof rows)[number]) => r.learned_json != null && String(r.learned_json) !== "[]";
  const split = (list: typeof rows) => ({ ratings: list.length, up: list.filter((r) => Number(r.rating) === 1).length });

  return {
    ratings: rows.length,
    up: rows.length - downs.length,
    answersRated: rows.filter((r) => r.target !== "report").length,
    reportsRated: rows.filter((r) => r.target === "report").length,
    rateable,
    topReason: top ? { reason: top[0], count: top[1], downs: downs.length } : null,
    learning: { withLessons: split(answers.filter(learned)), without: split(answers.filter((r) => !learned(r))) },
    comments: rows
      .filter((r) => r.comment != null)
      .slice(0, 5)
      .map((r) => ({
        comment: String(r.comment),
        subject: subject(r.input_json),
        model: r.model == null ? null : String(r.model),
        tone: r.tone == null ? null : String(r.tone),
        length: r.answer_length == null ? null : String(r.answer_length),
        at: String(r.updated_at),
      })),
  };
}
