import { describe, expect, it } from "vitest";
import type { RunSummary } from "@/backend/agent/runner";
import { askableReports, pickReport } from "@/frontend/lib/client/ask-reports";

const run = (runId: string, createdAt: string, saved: boolean): RunSummary => ({
  runId,
  mode: "market",
  status: saved ? "done" : "stopped",
  createdAt,
  title: runId,
  saved,
});

describe("askableReports", () => {
  it("offers saved reports only, newest first", () => {
    const runs = [run("old", "2026-11-30T10:00:00Z", true), run("stopped", "2026-12-04T09:00:00Z", false), run("new", "2026-12-03T10:00:00Z", true)];
    expect(askableReports(runs).map((r) => r.runId)).toEqual(["new", "old"]);
  });

  it("offers nothing when no report is saved", () => {
    expect(askableReports([run("stopped", "2026-12-04T09:00:00Z", false)])).toEqual([]);
  });
});

describe("pickReport", () => {
  const offered = [run("new", "2026-12-03T10:00:00Z", true), run("old", "2026-11-30T10:00:00Z", true)];

  it("keeps the report already chosen while it is still offered", () => {
    expect(pickReport(offered, "old")).toBe("old");
  });

  it("falls back to the newest when nothing is chosen or the choice is gone", () => {
    expect(pickReport(offered, null)).toBe("new");
    expect(pickReport(offered, "deleted")).toBe("new");
  });

  it("picks nothing when no report is offered", () => {
    expect(pickReport([], "old")).toBeNull();
  });
});
