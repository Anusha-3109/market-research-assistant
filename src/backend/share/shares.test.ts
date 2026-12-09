import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { Accounts } from "@/backend/auth/accounts";
import { openDatabase } from "@/backend/db";
import { sampleMarketReport } from "@/backend/report/fixtures";
import { ReportStore } from "@/backend/report/store";
import { looksLikeToken, MAX_ACTIVE_SHARES, ShareError, ShareStore } from "@/backend/share/shares";

let db: Client;
let userId: string;
let clock: Date;
let shares: ShareStore;
const PASSWORD = "correct horse battery";

beforeEach(async () => {
  db = await openDatabase(":memory:");
  clock = new Date("2026-12-07T12:00:00Z");
  userId = (await new Accounts(db).signUp("owner@example.com", PASSWORD, undefined)).id;
  const store = new ReportStore(db);
  await store.createRun("run-1", "market", sampleMarketReport().input, userId);
  await store.saveReport({ ...sampleMarketReport(), runId: "run-1" });
  shares = new ShareStore(db, () => clock);
});

describe("ShareStore", () => {
  it("makes a link that opens the report, storing only a hash of the token", async () => {
    const { token, link } = await shares.create("run-1", userId, 7);
    expect(looksLikeToken(token)).toBe(true);
    expect(link.expiresAt).toBe("2026-12-14T12:00:00.000Z");
    expect(await shares.open(token)).toEqual({ runId: "run-1", userId, expiresAt: link.expiresAt });
    const stored = await db.execute("SELECT * FROM shares");
    expect(JSON.stringify(stored.rows)).not.toContain(token);
  });

  it("stops working when it expires", async () => {
    const { token } = await shares.create("run-1", userId, 1);
    clock = new Date("2026-12-08T12:00:01Z");
    expect(await shares.open(token)).toBeNull();
    expect(await shares.list("run-1", userId)).toEqual([]);
  });

  it("stops working at once when turned off, and only its owner can turn it off", async () => {
    const { token, link } = await shares.create("run-1", userId, 30);
    expect(await shares.revoke("run-1", "someone-else", link.id)).toBe(false);
    expect(await shares.open(token)).not.toBeNull();
    expect(await shares.revoke("run-1", userId, link.id)).toBe(true);
    expect(await shares.open(token)).toBeNull();
    expect(await shares.revoke("run-1", userId, link.id)).toBe(false);
  });

  it("refuses a duration that is not offered, an unsaved report, and more than the limit", async () => {
    await expect(shares.create("run-1", userId, 365)).rejects.toThrow(ShareError);
    await new ReportStore(db).createRun("run-unsaved", "market", sampleMarketReport().input, userId);
    await expect(shares.create("run-unsaved", userId, 7)).rejects.toThrow(/saved report/);
    for (let i = 0; i < MAX_ACTIVE_SHARES; i++) await shares.create("run-1", userId, 7);
    await expect(shares.create("run-1", userId, 7)).rejects.toThrow(/at most/);
  });

  it("opens nothing for a wrong, malformed or empty token", async () => {
    await shares.create("run-1", userId, 7);
    expect(await shares.open("A".repeat(43))).toBeNull();
    expect(await shares.open("' OR 1=1 --")).toBeNull();
    expect(await shares.open("")).toBeNull();
  });

  it("stops working when the report is no longer saved", async () => {
    const { token } = await shares.create("run-1", userId, 7);
    await db.execute("DELETE FROM sources WHERE run_id = 'run-1'");
    await db.execute("DELETE FROM reports WHERE run_id = 'run-1'");
    expect(await shares.open(token)).toBeNull();
  });

  it("is removed with the account", async () => {
    const { token } = await shares.create("run-1", userId, 7);
    await new Accounts(db).deleteAccount(userId, PASSWORD);
    expect(await shares.open(token)).toBeNull();
    expect((await db.execute("SELECT COUNT(*) AS n FROM shares")).rows[0].n).toBe(0);
  });
});
