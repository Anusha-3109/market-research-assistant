import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { Accounts } from "@/backend/auth/accounts";
import { openDatabase } from "@/backend/db";
import { feedbackHint, feedbackStats, listRatings, RatingError, saveRating, type RatingContext } from "./feedback";

const context: RatingContext = { model: "openai/gpt-4.1-mini", tone: "neutral", length: "balanced", temperature: 0, maxTokens: null };
const PASSWORD = "correct horse battery";
let db: Client;
let userId: string;

beforeEach(async () => {
  db = await openDatabase(":memory:");
  userId = (await new Accounts(db).signUp("owner@example.com", PASSWORD, undefined)).id;
  await db.execute({
    sql: `INSERT INTO runs (id, mode, input_json, status, created_at, updated_at, user_id) VALUES ('run-1', 'market', '{"product":"AI meeting assistant","country":"Germany"}', 'done', '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z', ?)`,
    args: [userId],
  });
});

const at = (iso: string) => new Date(iso);
const rate = (target: string, rating: "up" | "down" | null, extra: { reasons?: string[]; comment?: string | null } = {}, when = "2026-12-02T10:00:00Z") =>
  saveRating(db, { userId, runId: "run-1", target, rating, context, ...extra }, at(when));

describe("ratings", () => {
  it("keep one rating per answer: rating again replaces it, null takes it back", async () => {
    await rate("a1", "down", { reasons: ["too_long"], comment: "  Too much text  " });
    expect(await listRatings(db, userId, "run-1")).toEqual([{ target: "a1", rating: "down", reasons: ["too_long"], comment: "Too much text" }]);
    await rate("a1", "up", { reasons: ["too_long"], comment: "kept?" }); // reasons and comments only with a thumbs down
    expect(await listRatings(db, userId, "run-1")).toEqual([{ target: "a1", rating: "up", reasons: [], comment: null }]);
    await rate("a1", null);
    expect(await listRatings(db, userId, "run-1")).toEqual([]);
  });

  it("refuse a reason that does not fit what is rated, and cut a long comment", async () => {
    await expect(rate("a1", "down", { reasons: ["missed_company"] })).rejects.toBeInstanceOf(RatingError);
    await expect(rate("report", "down", { reasons: ["too_long"] })).rejects.toBeInstanceOf(RatingError);
    await rate("report", "down", { reasons: ["missed_company", "missed_company"], comment: "x".repeat(900) });
    const [saved] = await listRatings(db, userId, "run-1");
    expect(saved.reasons).toEqual(["missed_company"]);
    expect(saved.comment).toHaveLength(500);
  });

  it("keep what the answer was written with", async () => {
    await saveRating(db, { userId, runId: "run-1", target: "a1", rating: "up", context: { ...context, temperature: 0.3, maxTokens: 4000, tone: "formal" } });
    const row = (await db.execute(`SELECT model, tone, answer_length, temperature, max_tokens FROM ratings`)).rows[0];
    expect({ ...row }).toMatchObject({ model: "openai/gpt-4.1-mini", tone: "formal", answer_length: "balanced", temperature: 0.3, max_tokens: 4000 });
  });

  it("are deleted with the account", async () => {
    await rate("a1", "up");
    await new Accounts(db).deleteAccount(userId, PASSWORD);
    expect(Number((await db.execute(`SELECT COUNT(*) AS n FROM ratings`)).rows[0].n)).toBe(0);
  });
});

describe("the hint from ratings (no prompt change)", () => {
  it("suggests Short after two 'too long' in the last ten answer ratings, and stops once Short is chosen", async () => {
    await rate("a1", "down", { reasons: ["too_long"] }, "2026-12-02T10:00:00Z");
    expect(await feedbackHint(db, userId, "balanced")).toBeNull(); // once is not a pattern
    await rate("a2", "down", { reasons: ["too_long", "wrong_facts"] }, "2026-12-02T10:01:00Z");
    expect(await feedbackHint(db, userId, "balanced")).toBe("short");
    expect(await feedbackHint(db, userId, "short")).toBeNull();
    await rate("report", "down", { reasons: ["other"] }); // report ratings do not count
    expect(await feedbackHint(db, userId, "balanced")).toBe("short");
  });

  it("suggests Detailed for 'too short', nothing when both come up equally, and forgets old ratings", async () => {
    await rate("a1", "down", { reasons: ["too_short"] }, "2026-12-02T10:00:00Z");
    await rate("a2", "down", { reasons: ["too_short"] }, "2026-12-02T10:01:00Z");
    expect(await feedbackHint(db, userId, "balanced")).toBe("detailed");
    await rate("a3", "down", { reasons: ["too_long"] }, "2026-12-02T10:02:00Z");
    await rate("a4", "down", { reasons: ["too_long"] }, "2026-12-02T10:03:00Z");
    expect(await feedbackHint(db, userId, "balanced")).toBeNull();
    for (let i = 0; i < 10; i++) await rate(`b${i}`, "up", {}, `2026-12-02T11:0${i}:00Z`); // ten newer ratings push the old ones out
    expect(await feedbackHint(db, userId, "balanced")).toBeNull();
  });
});

describe("the Feedback numbers (Settings, Admin)", () => {
  it("count the last 7 days: helpful share, what was rated, the top reason and the newest comments", async () => {
    await rate("a1", "up", {}, "2026-12-02T09:00:00Z");
    await rate("a2", "down", { reasons: ["missing_sources", "too_long"], comment: "Wanted the price per seat" }, "2026-12-02T10:00:00Z");
    await rate("report", "down", { reasons: ["missing_prices"] }, "2026-12-02T11:00:00Z");
    await saveRating(db, { userId, runId: "run-1", target: "old", rating: "down", reasons: ["other"], context }, at("2026-11-20T10:00:00Z"));
    const stats = await feedbackStats(db, at("2026-12-02T12:00:00Z"));
    expect(stats).toMatchObject({ ratings: 3, up: 1, answersRated: 2, reportsRated: 1 });
    expect(stats.topReason?.downs).toBe(2);
    expect(stats.comments).toEqual([
      { comment: "Wanted the price per seat", subject: "AI meeting assistant, Germany", model: "openai/gpt-4.1-mini", tone: "neutral", length: "balanced", at: "2026-12-02T10:00:00.000Z" },
    ]);
  });

  it("show nothing yet without ratings", async () => {
    expect(await feedbackStats(db)).toMatchObject({ ratings: 0, up: 0, topReason: null, comments: [] });
  });
});
