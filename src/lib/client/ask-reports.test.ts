import { describe, expect, it } from "vitest";
import type { RunSummary } from "@/lib/agent/runner";
import { askableReports } from "@/lib/client/ask-reports";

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
