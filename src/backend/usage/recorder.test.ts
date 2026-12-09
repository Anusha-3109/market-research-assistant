import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/backend/db";
import { cleanTarget, describeError, summarise, UsageRecorder } from "@/backend/usage/recorder";

let db: Client;
let clock: number;
let recorder: UsageRecorder;

beforeEach(async () => {
  db = await openDatabase(":memory:");
  clock = Date.parse("2026-11-30T10:00:00Z");
  recorder = new UsageRecorder(db, () => clock);
});

const modelStep = { runId: "run-1", step: "find_competitors", kind: "model" as const, provider: "openrouter" };

describe("what a call did (the Usage panel)", () => {
  it("saves the query and how much came back, and reads them back", async () => {
    const { event } = await recorder.track(
      { runId: "run-1", step: "web_search", kind: "search", provider: "firecrawl", target: "AI meeting assistant Germany" },
      async () => ["a", "b", "c"],
      (results) => ({ credits: 2, count: results.length, unit: "results" }),
    );
    expect(event.detail).toEqual({ target: "AI meeting assistant Germany", count: 3, unit: "results" });
    expect((await recorder.listRun("run-1"))[0].detail).toEqual({ target: "AI meeting assistant Germany", count: 3, unit: "results" });
  });

  it("keeps the target of a failed call, and saves nothing when there is nothing to say", async () => {
    await recorder.track({ runId: "run-1", step: "page_reading", kind: "page_read", provider: "firecrawl", target: "https://protokolla.test/preise" }, async () => {
      throw new Error("timed out");
    }, () => ({})).catch(() => undefined);
    await recorder.track(modelStep, async () => "x", () => ({ inputTokens: 5 }));
    const [failed, plain] = await recorder.listRun("run-1");
    expect(failed.detail).toEqual({ target: "https://protokolla.test/preise" });
    expect(plain.detail).toBeNull();
  });

  it("marks a page that does not exist as missing: from the tool, and when it was remembered", async () => {
    const page = { runId: "run-1", step: "page_reading", kind: "page_read" as const, provider: "plain_reader", target: "https://shop.test/impressum" };
    const notFound = Object.assign(new Error("Direct download: HTTP 404"), { failure: "not_found" });
    const remembered = Object.assign(new Error("All sources failed"), { fallbacks: [{ failure: "unavailable" }, { failure: "not_found" }] });
    await recorder.track(page, async () => Promise.reject(notFound), () => ({})).catch(() => undefined);
    await recorder.save(page, {}, 0, remembered);
    await recorder.save(page, {}, 0, Object.assign(new Error("timed out"), { failure: "unavailable" }));
    expect((await recorder.listRun("run-1")).map((e) => e.detail?.missing ?? false)).toEqual([true, true, false]);
  });

  it("reads rows from before details were saved", async () => {
    await db.execute(`INSERT INTO usage_events (id, run_id, step, kind, provider, cost_source, latency_ms, status, created_at, detail_json)
      VALUES ('old', 'run-2', 'web_search', 'search', 'firecrawl', 'unknown', 10, 'ok', '2026-11-01T00:00:00Z', NULL),
             ('bad', 'run-2', 'web_search', 'search', 'firecrawl', 'unknown', 10, 'ok', '2026-11-01T00:00:01Z', 'not json')`);
    expect((await recorder.listRun("run-2")).map((e) => e.detail)).toEqual([null, null]);
  });

  it.each([
    ["drops a web address's query string and fragment (they can carry tokens)", "https://shop.test/preise?session=abc123#plans", "https://shop.test/preise"],
    ["drops a trailing slash", "https://protokolla.test/", "https://protokolla.test"],
    ["makes one line without control characters", "KI\nMeeting\u0000 Assistent", "KI Meeting Assistent"],
    ["shortens long text", "x".repeat(300), `${"x".repeat(159)}…`],
  ])("cleanTarget %s", (_, input, expected) => {
    expect(cleanTarget(input)).toBe(expected);
  });
});

describe("UsageRecorder.track", () => {
  it("saves a row with tokens, cost and time taken", async () => {
    const { result, event } = await recorder.track(
      modelStep,
      async () => {
        clock += 1200;
        return "answer";
      },
      () => ({ model: "openai/gpt-4.1-mini", inputTokens: 100, outputTokens: 20, costUsd: 0.0001, costSource: "reported" }),
    );
    expect(result).toBe("answer");
    expect(event).toMatchObject({ status: "ok", latencyMs: 1200, inputTokens: 100, costUsd: 0.0001 });
    expect(await recorder.listRun("run-1")).toEqual([event]);
  });

  it("saves the row even when the step fails, and passes the error on", async () => {
    await expect(
      recorder.track(
        modelStep,
        async () => {
          clock += 300;
          throw new Error("timed out");
        },
        () => ({}),
      ),
    ).rejects.toThrow("timed out");
    const [event] = await recorder.listRun("run-1");
    expect(event).toMatchObject({ status: "error", error: "Error: timed out", latencyMs: 300, costSource: "unknown" });
  });

  it("keeps earlier steps when a later one fails (a stopped run keeps its usage)", async () => {
    await recorder.track(modelStep, async () => "a", () => ({ costUsd: 0.002, costSource: "reported" }));
    await recorder.track(
      { runId: "run-1", step: "read_prices", kind: "page_read", provider: "firecrawl" },
      async () => "page",
      () => ({ credits: 1, costSource: "unknown" }),
    );
    await recorder
      .track({ ...modelStep, step: "write_report" }, async () => {
        throw new Error("stopped by user");
      }, () => ({}))
      .catch(() => undefined);

    const totals = await recorder.totals("run-1");
    expect(totals).toMatchObject({ steps: 3, failedSteps: 1, credits: 1, costUsd: 0.002, costIncomplete: true });
  });

  it("still saves the row when measuring the result fails", async () => {
    const { event } = await recorder.track(modelStep, async () => "x", () => {
      throw new Error("bad shape");
    });
    expect(event).toMatchObject({ status: "ok", costSource: "unknown" });
  });

  it("keeps runs apart", async () => {
    await recorder.track(modelStep, async () => "a", () => ({}));
    await recorder.track({ ...modelStep, runId: "run-2" }, async () => "b", () => ({}));
    expect(await recorder.listRun("run-1")).toHaveLength(1);
    expect(await recorder.listRun("run-2")).toHaveLength(1);
  });
});

describe("summarise", () => {
  it("returns zeros for a run with no steps", () => {
    expect(summarise("empty", [])).toMatchObject({ steps: 0, costUsd: 0, costIncomplete: false });
  });
});

describe("describeError", () => {
  it("removes API keys and bearer tokens from error text", () => {
    const text = describeError(new Error("401 for key sk-or-v1-abcdef123456 with Bearer abc.def-123"));
    expect(text).not.toContain("abcdef123456");
    expect(text).not.toContain("abc.def-123");
    expect(text).toContain("[redacted key]");
  });
});
