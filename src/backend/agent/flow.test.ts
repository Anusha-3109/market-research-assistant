import { describe, expect, it } from "vitest";
import { buildFlow, StageLog, stageEntries, toolOf } from "@/backend/agent/flow";
import { openDatabase } from "@/backend/db";
import { ReportStore } from "@/backend/report/store";
import type { UsageEvent } from "@/backend/usage/types";

const T0 = Date.parse("2026-12-07T10:00:00.000Z");
const at = (s: number) => new Date(T0 + s * 1000).toISOString();

/** A call that started at `start` seconds and took `took` seconds. */
function call(step: string, kind: UsageEvent["kind"], start: number, took: number, extra: Partial<UsageEvent> = {}): UsageEvent {
  return {
    id: `${step}-${start}`,
    runId: "run-1",
    step,
    kind,
    provider: kind === "model" ? "openrouter" : "firecrawl",
    model: null,
    inputTokens: null,
    outputTokens: null,
    credits: null,
    costUsd: kind === "model" ? 0.001 : null,
    costSource: "reported",
    latencyMs: took * 1000,
    status: "ok",
    error: null,
    createdAt: at(start + took),
    detail: null,
    ...extra,
  };
}

const entries = [
  { stage: "plan", startedAt: at(0) },
  { stage: "find_candidates", startedAt: at(6) },
  { stage: "verify", startedAt: at(32) },
];
const events = [
  call("plan_searches", "model", 0, 2, { costUsd: 0.002 }),
  call("web_search", "search", 2, 1),
  call("web_search", "search", 3, 1),
  call("page_reading", "page_read", 7, 3), // started after find_candidates began: belongs there
  call("news_search", "search", 10, 1),
  call("find_candidates", "model", 12, 10, { costUsd: 0.009 }),
  call("page_reading", "page_read", 33, 2, { status: "error", error: "timeout" }),
  call("verify_competitor", "model", 36, 4, { costUsd: 0.01 }),
  call("verify_competitor", "model", 37, 5, { costUsd: null }),
];

describe("run flow", () => {
  it("places each call under the step that was running when it started", () => {
    const flow = buildFlow("market", "running", entries, events)!;
    const [plan, find, verify] = flow.stages;
    expect(plan).toMatchObject({ stage: "plan", state: "done", durationMs: 6000, costUsd: 0.002, failed: 0 });
    expect(plan.tools).toEqual([
      { tool: "model", calls: 1 },
      { tool: "search", calls: 2 },
    ]);
    expect(find.tools).toEqual([
      { tool: "model", calls: 1 },
      { tool: "news", calls: 1 },
      { tool: "pages", calls: 1 },
    ]);
    expect(find).toMatchObject({ state: "done", durationMs: 26000, costUsd: 0.009 });
    // The step still running: its time keeps counting on the page, an unknown model cost makes it "at least".
    expect(verify).toMatchObject({ state: "now", durationMs: 0, openSince: at(32), failed: 1, costIncomplete: true });
    expect(verify.costUsd).toBeCloseTo(0.01);
  });

  it("shows the steps still to come while the run works, without optional ones", () => {
    const market = buildFlow("market", "running", entries, events)!;
    expect(market.stages.map((s) => s.stage)).toEqual(["plan", "find_candidates", "verify", "review", "read_prices", "market_research", "eu_funding", "write", "finalize", "save"]);
    expect(market.stages.slice(3).every((s) => s.state === "next")).toBe(true);
    const deep = buildFlow("deep_dive", "running", [{ stage: "resolve_company", startedAt: at(0) }], [])!;
    expect(deep.stages.map((s) => s.stage)).not.toContain("add_companies");
  });

  it("marks the waiting step, and a step run again counts its runs once each", () => {
    const loop = [
      ...entries,
      { stage: "review", startedAt: at(45) },
      { stage: "review", startedAt: at(120) }, // continued after your answer
      { stage: "verify", startedAt: at(120) },
      { stage: "review", startedAt: at(150) },
    ];
    const flow = buildFlow("market", "waiting_review", loop, events)!;
    const review = flow.stages.find((s) => s.stage === "review")!;
    const verify = flow.stages.find((s) => s.stage === "verify")!;
    expect(review).toMatchObject({ state: "waiting", runs: 2, openSince: at(150) });
    expect(verify).toMatchObject({ state: "done", runs: 2, durationMs: 13000 + 30000 });
  });

  it("ends with the last step stopped or failed and nothing still to come", () => {
    const stopped = buildFlow("market", "stopped", entries, events)!;
    expect(stopped.stages.map((s) => s.state)).toEqual(["done", "done", "stopped"]);
    // A finished step's time runs to its last call's end.
    expect(stopped.stages[2]).toMatchObject({ durationMs: 10000, openSince: null });
    expect(buildFlow("market", "failed", entries, events)!.stages[2].state).toBe("failed");
  });

  it("has no flow for runs from before steps were noted, and leaves out unknown steps and picture loads", () => {
    expect(buildFlow("market", "done", [], events)).toBeNull();
    expect(buildFlow("market", "done", [{ stage: "not_a_step", startedAt: at(0) }], events)).toBeNull();
    const flow = buildFlow("market", "done", [{ stage: "plan", startedAt: at(0) }], [call("link_preview", "page_read", 500, 1), call("competitor_logo", "page_read", 501, 1)])!;
    expect(flow.stages[0]).toMatchObject({ tools: [], durationMs: 0 });
  });

  it("names the tool of a call", () => {
    expect(toolOf({ step: "SEC_filings_list", kind: "search" })).toBe("sec");
    expect(toolOf({ step: "SEC_document", kind: "page_read" })).toBe("sec");
    expect(toolOf({ step: "CORDIS_organisation_search", kind: "search" })).toBe("cordis");
    expect(toolOf({ step: "news_search", kind: "search" })).toBe("news");
    expect(toolOf({ step: "web_search", kind: "search" })).toBe("search");
    expect(toolOf({ step: "page_reading", kind: "page_read" })).toBe("pages");
    expect(toolOf({ step: "write_analysis", kind: "model" })).toBe("model");
  });

  it("notes and reads back when steps start", async () => {
    const db = await openDatabase("file::memory:");
    const store = new ReportStore(db);
    for (const id of ["run-1", "run-2"]) await store.createRun(id, "market", { product: "CRM", country: "Germany" }, null, "test-model");
    let now = T0;
    const log = new StageLog(db, "run-1", () => now);
    await log.enter("plan");
    now += 5000;
    await log.enter("find_candidates");
    await new StageLog(db, "run-2", () => now).enter("plan");
    expect(await stageEntries(db, "run-1")).toEqual([
      { stage: "plan", startedAt: at(0) },
      { stage: "find_candidates", startedAt: at(5) },
    ]);
  });
});
