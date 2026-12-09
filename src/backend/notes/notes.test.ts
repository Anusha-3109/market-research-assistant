import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { Accounts } from "@/backend/auth/accounts";
import { openDatabase } from "@/backend/db";
import { MAX_NOTE_LENGTH, NoteError, NoteStore } from "@/backend/notes/notes";
import { factsOf } from "@/backend/report/age";
import { sampleMarketReport } from "@/backend/report/fixtures";
import { ReportStore } from "@/backend/report/store";

let db: Client;
let userId: string;
let clock: Date;
let notes: NoteStore;
let factId: string;
const PASSWORD = "correct horse battery";

beforeEach(async () => {
  db = await openDatabase(":memory:");
  clock = new Date("2026-12-07T12:00:00Z");
  userId = (await new Accounts(db).signUp("owner@example.com", PASSWORD, undefined)).id;
  const store = new ReportStore(db);
  await store.createRun("run-1", "market", sampleMarketReport().input, userId);
  await store.saveReport({ ...sampleMarketReport(), runId: "run-1" });
  factId = factsOf(sampleMarketReport())[0].id;
  notes = new NoteStore(db, () => clock);
});

describe("NoteStore", () => {
  it("saves a note on a fact, trimmed, and lists it for its owner only", async () => {
    const saved = await notes.save("run-1", userId, factId, "  Ask the supplier about this.  ");
    expect(saved).toEqual({ factId, text: "Ask the supplier about this.", createdAt: clock.toISOString(), updatedAt: clock.toISOString() });
    expect(await notes.list("run-1", userId)).toEqual([saved]);
    expect(await notes.list("run-1", "someone-else")).toEqual([]);
  });

  it("replaces the note when the same fact is noted again, keeping when it was first written", async () => {
    await notes.save("run-1", userId, factId, "first");
    clock = new Date("2026-12-08T09:00:00Z");
    const again = await notes.save("run-1", userId, factId, "second");
    expect(again.text).toBe("second");
    expect(again.createdAt).toBe("2026-12-07T12:00:00.000Z");
    expect(again.updatedAt).toBe("2026-12-08T09:00:00.000Z");
    expect(await notes.list("run-1", userId)).toHaveLength(1);
  });

  it("refuses an empty or too long note, a fact not in the report and an unsaved report", async () => {
    await expect(notes.save("run-1", userId, factId, "   ")).rejects.toThrow(NoteError);
    await expect(notes.save("run-1", userId, factId, "x".repeat(MAX_NOTE_LENGTH + 1))).rejects.toThrow(/at most/);
    await expect(notes.save("run-1", userId, "F9999", "a note")).rejects.toThrow(/not in the report/);
    await new ReportStore(db).createRun("run-unsaved", "market", sampleMarketReport().input, userId);
    await expect(notes.save("run-unsaved", userId, factId, "a note")).rejects.toThrow(/saved report/);
    expect(await notes.list("run-1", userId)).toEqual([]);
  });

  it("deletes a note, only its owner's, and says when there was none", async () => {
    await notes.save("run-1", userId, factId, "a note");
    expect(await notes.remove("run-1", "someone-else", factId)).toBe(false);
    expect(await notes.remove("run-1", userId, factId)).toBe(true);
    expect(await notes.remove("run-1", userId, factId)).toBe(false);
    expect(await notes.list("run-1", userId)).toEqual([]);
  });

  it("is removed with the account", async () => {
    await notes.save("run-1", userId, factId, "a note");
    await new Accounts(db).deleteAccount(userId, PASSWORD);
    expect((await db.execute("SELECT COUNT(*) AS n FROM notes")).rows[0].n).toBe(0);
  });
});
