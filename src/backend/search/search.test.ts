import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { Accounts } from "@/backend/auth/accounts";
import { openDatabase } from "@/backend/db";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";
import { ReportStore } from "@/backend/report/store";
import { itemsOf, matchItems } from "@/backend/search/match";
import { searchIndex } from "@/backend/search/search";

const AT = "2026-12-07T12:00:00.000Z";

describe("itemsOf", () => {
  it("lists a market report and its included competitors, not the dropped ones", () => {
    const items = itemsOf(sampleMarketReport(), AT);
    expect(items[0]).toMatchObject({ kind: "report", name: sampleMarketReport().title, terms: ["AI meeting assistant", "Germany"] });
    expect(items.filter((i) => i.kind === "competitor").map((i) => i.name)).toEqual(["Protokolla"]);
  });

  it("lists a deep-dive's company, its relationships and named customers, each once", () => {
    const r = cerenceDeepDive();
    r.body.relationships.push({ ...r.body.relationships[1], company: "VOLKSWAGEN" });
    const items = itemsOf(r, AT);
    expect(items.find((i) => i.role === "self")?.name).toBe(r.body.company.name);
    expect(items.filter((i) => i.kind === "competitor").map((i) => i.name)).toContain("SoundHound");
    expect(items.filter((i) => nameIs(i.name, "volkswagen"))).toHaveLength(1);
    expect(items.some((i) => i.name === "BYD" && i.role === "customer")).toBe(true);
    // An unnamed customer ("a major Japanese automaker") is never offered as a name.
    expect(items.some((i) => /automaker/i.test(i.name))).toBe(false);
  });
});

const nameIs = (a: string, b: string) => a.toLowerCase() === b;

describe("matchItems", () => {
  const items = [...itemsOf(sampleMarketReport(), AT), ...itemsOf(cerenceDeepDive(), AT)];

  it("ignores case and accents, and finds part of a name", () => {
    const withAccent = [...items, { ...items[1], name: "Müller Systeme" }];
    expect(matchItems(withAccent, "muller")[0].name).toBe("Müller Systeme");
    expect(matchItems(items, "SOUND").map((i) => i.name)).toContain("SoundHound");
  });

  it("finds a report by its product or country, and needs every word", () => {
    expect(matchItems(items, "germany meeting").map((i) => i.kind)).toEqual(["report"]);
    expect(matchItems(items, "germany cerence")).toEqual([]);
  });

  it("puts names that start with the query first", () => {
    const list = [{ ...items[1], name: "Notiva for Volks" }, { ...items[1], name: "Volksbot" }];
    expect(matchItems(list, "volks").map((i) => i.name)).toEqual(["Volksbot", "Notiva for Volks"]);
  });

  it("finds nothing for an empty query or one that matches nothing, and keeps to the limit", () => {
    expect(matchItems(items, "   ")).toEqual([]);
    expect(matchItems(items, "zzzz")).toEqual([]);
    expect(matchItems(items, "e", 2)).toHaveLength(2);
  });
});

describe("searchIndex", () => {
  let db: Client;
  let owner: string;
  let other: string;

  beforeEach(async () => {
    db = await openDatabase(":memory:");
    owner = (await new Accounts(db).signUp("owner@example.com", "correct horse battery", undefined)).id;
    other = (await new Accounts(db, { inviteCode: "join-markavi-2026" }).signUp("other@example.com", "a different passphrase", "join-markavi-2026")).id;
    const store = new ReportStore(db);
    await store.createRun("run-1", "market", sampleMarketReport().input, owner);
    await store.saveReport({ ...sampleMarketReport(), runId: "run-1" });
    await store.createRun("run-unsaved", "market", sampleMarketReport().input, owner);
    await store.createRun("run-theirs", "deep_dive", cerenceDeepDive().input, other);
    await store.saveReport({ ...cerenceDeepDive(), runId: "run-theirs" });
  });

  it("holds only the account's own saved reports", async () => {
    const items = await searchIndex(db, owner);
    expect([...new Set(items.map((i) => i.runId))]).toEqual(["run-1"]);
    expect((await searchIndex(db, other)).every((i) => i.runId === "run-theirs")).toBe(true);
  });

  it("leaves out a stored report that no longer passes its checks", async () => {
    await db.execute({ sql: `UPDATE reports SET report_json = '{"broken":true}' WHERE run_id = 'run-1'`, args: [] });
    expect(await searchIndex(db, owner)).toEqual([]);
  });
});
