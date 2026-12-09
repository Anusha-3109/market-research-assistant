import { describe, expect, it } from "vitest";
import { ASK_STEP, callStatus, timeline, usageBreakdown } from "@/backend/usage/breakdown";
import type { UsageEvent } from "@/backend/usage/types";

const T0 = Date.parse("2026-12-02T10:00:00Z");
let n = 0;

/** A usage row that ended `endS` seconds after T0 and took `latencyS` seconds. */
function row(endS: number, latencyS: number, extra: Partial<UsageEvent> = {}): UsageEvent {
  return {
    id: `e${++n}`,
    runId: "run-1",
    step: "web_search",
    kind: "search",
    provider: "firecrawl",
    model: null,
    inputTokens: null,
    outputTokens: null,
    credits: null,
    costUsd: null,
    costSource: "unknown",
    latencyMs: latencyS * 1000,
    status: "ok",
    error: null,
    createdAt: new Date(T0 + endS * 1000).toISOString(),
    detail: null,
    ...extra,
  };
}

const model = (endS: number, latencyS: number, step: string, cost: number, extra: Partial<UsageEvent> = {}) =>
  row(endS, latencyS, { step, kind: "model", provider: "openrouter", model: "openai/gpt-4.1-mini", inputTokens: 1000, outputTokens: 100, costUsd: cost, costSource: "reported", ...extra });

describe("pages that do not exist", () => {
  const page = { kind: "page_read" as const, step: "page_reading", provider: "plain_reader", status: "error" as const };

  it("are shown as not found, apart from real failures, also in rows saved before the flag", () => {
    const b = usageBreakdown("run-1", [
      row(1, 1, { ...page, error: "ProviderError: Direct download: HTTP 404", detail: { target: "https://shop.test/impressum", missing: true } }),
      row(2, 1, { ...page, error: "ProviderError: Tavily: 404 page not found", provider: "tavily" }), // older row: from its text
      row(3, 0, { ...page, provider: "firecrawl (cache)", error: "AllProvidersFailedError: All sources failed for page reading: Firecrawl (not found)" }),
      row(4, 1, { ...page, error: "ProviderError: Direct download: HTTP 404, and the site's main page did not answer a plain download either" }),
      row(5, 1, { ...page, provider: "firecrawl", error: "ProviderError: Firecrawl: timed out" }),
      row(6, 1, { kind: "search", status: "error", error: "ProviderError: Firecrawl: HTTP 404" }), // a search service's 404 is a failure
    ]);
    expect(b.calls.map((c) => c.status)).toEqual(["missing", "missing", "missing", "error", "error", "error"]);
    expect(b.counts).toEqual({ failed: 3, missing: 3 });
    expect(b.byProvider.find((p) => p.provider === "plain_reader")).toMatchObject({ ok: 0, failed: 1, missing: 1 });
    expect(b.timeline.items.map((i) => i.status).slice(0, 3)).toEqual(["missing", "missing", "missing"]);
  });

  it("a flag saved as false wins over the text", () => {
    expect(callStatus({ ...page, error: "ProviderError: Direct download: HTTP 404", detail: { missing: false } })).toBe("error");
    expect(callStatus({ ...page, status: "ok", error: null, detail: null })).toBe("ok");
  });
});

describe("usageBreakdown", () => {
  const events = [
    model(2, 2, "plan_searches", 0.001),
    row(4, 1, { credits: 2, detail: { target: "AI meeting assistant Germany", count: 8, unit: "results" } }),
    row(9, 5, { kind: "page_read", step: "page_reading", status: "error", error: "ProviderError: Firecrawl: timed out" }),
    row(11, 2, { kind: "page_read", step: "page_reading", provider: "tavily", credits: 1 }),
    row(11, 0, { provider: "firecrawl (cache)", credits: 0, costUsd: 0, costSource: "estimated" }),
    model(15, 4, "verify_competitor", 0.004),
    model(18, 3, "verify_competitor", 0.003),
    model(100, 2, ASK_STEP, 0.0005, { runId: "ask:run-1", step: "ask_report", model: "openai/gpt-5.4-mini" }),
  ];
  const b = usageBreakdown("run-1", events);

  it("adds up every call, research and Ask, with failures counted", () => {
    expect(b.totals).toMatchObject({ steps: 8, failedSteps: 1, inputTokens: 4000, outputTokens: 400, credits: 3 });
    expect(b.totals.costUsd).toBeCloseTo(0.0085);
  });

  it("lists steps by model cost, then by number of calls", () => {
    expect(b.byStep.map((s) => [s.step, s.calls])).toEqual([
      ["verify_competitor", 2],
      ["plan_searches", 1],
      [ASK_STEP, 1],
      ["web_search", 2],
      ["page_reading", 2],
    ]);
    expect(b.byStep[0].costUsd).toBeCloseTo(0.007);
    expect(b.byStep.find((s) => s.step === "web_search")!.credits).toBe(2);
  });

  it("groups calls by provider: a cache hit counts for its tool, failures apart, models last and per model", () => {
    expect(b.byProvider.map((p) => [p.provider, p.model, p.ok, p.failed, p.cached])).toEqual([
      ["firecrawl", null, 2, 1, 1],
      ["tavily", null, 1, 0, 0],
      ["openrouter", "openai/gpt-4.1-mini", 3, 0, 0],
      ["openrouter", "openai/gpt-5.4-mini", 1, 0, 0],
    ]);
  });

  it("keeps each call's details, marks cache hits and files Ask under its own step", () => {
    expect(b.calls[1]).toMatchObject({ provider: "firecrawl", fromCache: false, detail: { target: "AI meeting assistant Germany", count: 8, unit: "results" } });
    expect(b.calls.find((c) => c.fromCache)).toMatchObject({ provider: "firecrawl" });
    expect(b.calls.find((c) => c.status === "error")).toMatchObject({ error: "ProviderError: Firecrawl: timed out", detail: null });
    expect(b.calls.at(-1)).toMatchObject({ step: ASK_STEP, model: "openai/gpt-5.4-mini" });
  });

  it("is empty for a run with no calls", () => {
    expect(usageBreakdown("run-1", [])).toMatchObject({ byStep: [], byProvider: [], calls: [], timeline: { activeMs: 0, items: [], pauses: [] } });
  });
});

describe("timeline", () => {
  it("places calls by when they started, as shares of the line", () => {
    const line = timeline([row(2, 2), row(6, 2), row(10, 4)]);
    expect(line.activeMs).toBe(10_000);
    expect(line.pauses).toEqual([]);
    expect(line.items.map((i) => [i.x, i.w])).toEqual([
      [0, 0.2],
      [0.4, 0.2],
      [0.6, 0.4],
    ]);
  });

  it("shortens a long pause (waiting for your review) to a dashed mark, and leaves it out of the work time", () => {
    // 4 s of work, a 10-minute review, 4 s of work.
    const line = timeline([row(4, 4), row(608, 4)]);
    expect(line.activeMs).toBe(8_000);
    expect(line.pauses).toHaveLength(1);
    expect(line.items[1].x).toBeCloseTo(0.6); // after 4 s and a 2 s gap, on a 10 s line
    expect(line.pauses[0]).toBeCloseTo(0.5);
  });

  it("counts calls that ran at the same time once", () => {
    expect(timeline([row(5, 5), row(5, 3)]).activeMs).toBe(5_000);
  });
});
