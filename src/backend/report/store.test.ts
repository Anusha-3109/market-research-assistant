import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/backend/db";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";
import { ReportCheckError, ReportStore } from "@/backend/report/store";

let db: Client;
let store: ReportStore;

beforeEach(async () => {
  db = await openDatabase(":memory:");
  store = new ReportStore(db, () => new Date("2026-11-30T12:00:00Z"));
});

describe("ReportStore", () => {
  it("saves and loads both sample reports unchanged", async () => {
    for (const report of [cerenceDeepDive(), sampleMarketReport()]) {
      await store.createRun(report.runId, report.mode, report.input);
      await store.saveReport(report);
      expect(await store.loadReport(report.runId)).toEqual(report);
    }
  });

  it("keeps sources in their own table", async () => {
    const report = cerenceDeepDive();
    await store.createRun(report.runId, report.mode, report.input);
    await store.saveReport(report);
    const { rows } = await db.execute("SELECT id, official FROM sources ORDER BY id");
    expect(rows.map((r) => [r.id, r.official])).toEqual([
      ["S1", 1],
      ["S2", 1],
      ["S3", 1],
      ["S4", 0],
      ["S5", 0],
    ]);
    const stored = await db.execute("SELECT report_json FROM reports");
    expect(JSON.parse(String(stored.rows[0].report_json))).not.toHaveProperty("sources");
  });

  it("does not save a report that breaks a rule, and lists the problems", async () => {
    const report = cerenceDeepDive();
    await store.createRun(report.runId, report.mode, report.input);
    report.body.customerWins[1].customerName = "Toyota";
    report.body.revenue[0].fact.sourceIds = [];

    const error = await store.saveReport(report).catch((e) => e);
    expect(error).toBeInstanceOf(ReportCheckError);
    expect((error as ReportCheckError).issues.map((i) => i.code).sort()).toEqual([
      "customer_name_not_in_quote",
      "fact_no_source",
    ]);
    expect(await store.loadReport(report.runId)).toBeNull();
  });

  it("replaces a run's report and sources when saved again", async () => {
    const report = sampleMarketReport();
    await store.createRun(report.runId, report.mode, report.input);
    await store.saveReport(report);

    report.sources = report.sources.slice(0, 2);
    report.body.marketFigures = [];
    report.body.swot.opportunities[0].basedOn = ["F6"];
    await store.saveReport(report);

    expect(await store.loadReport(report.runId)).toEqual(report);
    const { rows } = await db.execute("SELECT COUNT(*) AS n FROM sources");
    expect(Number(rows[0].n)).toBe(2);
  });

  it("refuses a report for a run that does not exist or has another mode", async () => {
    await expect(store.saveReport(cerenceDeepDive())).rejects.toThrow(/does not exist/);
    await store.createRun("run-cerence", "market", { product: "x", country: "y" });
    await expect(store.saveReport(cerenceDeepDive())).rejects.toThrow(/market run/);
  });

  it("tracks a run's status", async () => {
    await store.createRun("run-1", "deep_dive", { company: "Cerence (CRNC)", market: "In-car voice AI" });
    await store.setRunStatus("run-1", "waiting_review");
    expect(await store.getRun("run-1")).toMatchObject({ status: "waiting_review", input: { company: "Cerence (CRNC)" } });
    await expect(store.setRunStatus("missing", "done")).rejects.toThrow(/does not exist/);
  });

  it("refuses a stored report from an unknown schema version", async () => {
    const report = cerenceDeepDive();
    await store.createRun(report.runId, report.mode, report.input);
    await store.saveReport(report);
    await db.execute("UPDATE reports SET report_json = json_set(report_json, '$.schemaVersion', 99)");
    await expect(store.loadReport(report.runId)).rejects.toThrow(/version 99/);
  });
});

describe("earlierSavedRun", () => {
  /** A saved market report for an account, at a given time. */
  async function saved(id: string, at: string, userId: string, input = { product: "AI meeting assistant", country: "Germany" }) {
    const s = new ReportStore(db, () => new Date(at));
    await s.createRun(id, "market", input, userId);
    await s.saveReport({ ...sampleMarketReport(), runId: id, input });
  }

  it("finds the newest earlier saved report of the same account on the same research", async () => {
    await saved("run-a", "2026-11-01T10:00:00Z", "u1");
    await saved("run-b", "2026-11-10T10:00:00Z", "u1", { product: "ai meeting assistant ", country: "germany" });
    await saved("run-c", "2026-12-01T10:00:00Z", "u1");
    expect(await store.earlierSavedRun("run-c", "u1")).toEqual({ runId: "run-b", createdAt: "2026-11-10T10:00:00.000Z" });
  });

  it("finds nothing for the first report, another account's or another country's", async () => {
    await saved("run-other-user", "2026-11-01T10:00:00Z", "u2");
    await saved("run-france", "2026-11-02T10:00:00Z", "u1", { product: "AI meeting assistant", country: "France" });
    await saved("run-now", "2026-12-01T10:00:00Z", "u1");
    expect(await store.earlierSavedRun("run-now", "u1")).toBeNull();
  });

  it("skips an earlier run that was never saved", async () => {
    await new ReportStore(db, () => new Date("2026-11-01T10:00:00Z")).createRun("run-unsaved", "market", { product: "AI meeting assistant", country: "Germany" }, "u1");
    await saved("run-now", "2026-12-01T10:00:00Z", "u1");
    expect(await store.earlierSavedRun("run-now", "u1")).toBeNull();
  });
});
