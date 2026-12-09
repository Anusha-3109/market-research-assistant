import type { Client } from "@libsql/client";
import { readAppSetting, writeAppSetting } from "@/backend/app-settings";
import { RECENT, REPEATS } from "@/backend/feedback";

/**
 * Learning from ratings (as in Sprint 3). A reason given with a thumbs down in at
 * least REPEATS of an account's last RECENT Ask answer ratings adds a fixed tip to
 * that account's Ask prompt. Only the fixed sentences below are ever added: a comment
 * is the user's own text, and the prompt is no place for instructions from outside.
 * The tips change how answers are worded, never the rules: answers still use only
 * the report's facts and pass the same checks. Research runs are not changed, so the
 * evaluated results stay valid.
 *
 * The owner turns learning on or off for every account (Settings, Admin); each
 * account can forget what was learned (ratings before that no longer count).
 */
export const LESSONS = ["wrong_facts", "missing_sources", "off_topic", "too_long", "too_short"] as const;
export type Lesson = (typeof LESSONS)[number];

const TIPS: Record<Lesson, string> = {
  wrong_facts: "Use each figure exactly as the facts state it, with its year when the fact gives one; never round, add up or compare figures the facts do not compare.",
  missing_sources: "End every sentence that states something with the ID of the fact it comes from, also short sentences.",
  off_topic: "Answer exactly the question asked, in the first sentence; leave out facts that do not help answer it.",
  too_long: "Keep the answer short: the direct answer first, then at most two supporting points.",
  too_short: "Give a fuller answer: the direct answer, then the key figures behind it with a short explanation.",
};

const KEY = "learn_from_ratings";

/** Whether Ask learns from ratings (on until the owner turns it off). */
export async function learningOn(db: Client): Promise<boolean> {
  return (await readAppSetting(db, KEY)) !== false;
}

export async function setLearning(db: Client, on: boolean, now: Date = new Date()): Promise<void> {
  await writeAppSetting(db, KEY, on, now);
}

/** "Forget what was learned": earlier ratings stay saved (and in the owner's numbers) but stop counting. */
export async function forgetLessons(db: Client, userId: string, now: Date = new Date()): Promise<void> {
  await db.execute({ sql: `UPDATE users SET lessons_from = ? WHERE id = ?`, args: [now.toISOString(), userId] });
}

/** The reasons in the account's last RECENT answer ratings that count (after a Forget), newest first. */
export async function recentAnswerReasons(db: Client, userId: string): Promise<string[][]> {
  const { rows } = await db.execute({
    sql: `SELECT reasons_json FROM ratings WHERE user_id = ? AND target != 'report' AND (updated_at > COALESCE((SELECT lessons_from FROM users WHERE id = ?), ''))
          ORDER BY updated_at DESC, rowid DESC LIMIT ?`,
    args: [userId, userId, RECENT],
  });
  return rows.map((r) => JSON.parse(String(r.reasons_json)) as string[]);
}

/**
 * What Ask has learned for this account, in the order of LESSONS. "Too long" and
 * "too short" together cancel out, and the Length chosen in Settings wins: no
 * "shorter" tip with Detailed, no "fuller" tip with Short.
 */
export async function learnedLessons(db: Client, userId: string, length: string): Promise<Lesson[]> {
  if (!(await learningOn(db))) return [];
  const recent = await recentAnswerReasons(db, userId);
  let found = LESSONS.filter((lesson) => recent.filter((reasons) => reasons.includes(lesson)).length >= REPEATS);
  if (found.includes("too_long") && found.includes("too_short")) found = found.filter((l) => l !== "too_long" && l !== "too_short");
  if (length === "detailed") found = found.filter((l) => l !== "too_long");
  if (length === "short") found = found.filter((l) => l !== "too_short");
  return found;
}

/** The part added to the Ask prompt, or "" when nothing was learned. */
export function lessonInstruction(lessons: readonly Lesson[]): string {
  if (lessons.length === 0) return "";
  return (
    " This user rated earlier answers down for the same reason more than once. These tips change only how you word the answer; every rule above still applies. Keep to them unless the question asks for something else: " +
    lessons.map((lesson) => TIPS[lesson]).join(" ")
  );
}
