import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/lib/db";
import { describeError, summarise, UsageRecorder } from "@/lib/usage/recorder";

let db: Client;
let clock: number;
let recorder: UsageRecorder;

beforeEach(async () => {
  db = await openDatabase(":memory:");
  clock = Date.parse("2026-11-30T10:00:00Z");
  recorder = new UsageRecorder(db, () => clock);
});

const modelStep = { runId: "run-1", step: "find_competitors", kind: "model" as const, provider: "openrouter" };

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
