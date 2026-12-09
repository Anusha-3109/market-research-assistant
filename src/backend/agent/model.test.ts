import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { RunBudget } from "@/backend/agent/budget";
import type { AppConfig } from "@/backend/config";
import type { UsageRecorder } from "@/backend/usage/recorder";

const options: unknown[] = [];
const structuredOptions: Record<string, unknown>[] = [];
let answer: { raw: unknown; parsed: unknown } = { raw: {}, parsed: { ok: true } };
vi.mock("@/backend/llm", () => ({
  isAnthropicModel: (m: string) => m.startsWith("anthropic/"),
  createChatModel: (o: unknown) => {
    options.push(o);
    return {
      withStructuredOutput: (_schema: unknown, opts: Record<string, unknown>) => {
        structuredOptions.push(opts);
        return { invoke: async () => answer };
      },
    };
  },
}));
vi.mock("@/backend/usage/cost", () => ({ getModelPrice: async () => null, claudePrice: () => null, usageFromMessage: () => ({}) }));
const events: unknown[] = [];
vi.mock("@/backend/events", () => ({ noteEvent: (_db: unknown, e: unknown) => events.push(e) }));
vi.mock("@/backend/db", () => ({ getDatabase: async () => ({}) }));

const { OpenRouterCaller, keepWithinLimits } = await import("./model");

const budget = { check: async () => undefined } as unknown as RunBudget;
const tracked: Record<string, unknown>[] = [];
const recorder = {
  track: async (call: Record<string, unknown>, work: () => Promise<unknown>) => {
    tracked.push(call);
    return { result: await work() };
  },
} as unknown as UsageRecorder;
const config = { OPENROUTER_MODEL: "openai/gpt-4.1-mini", OPENROUTER_BASE_URL: "https://openrouter.test" } as AppConfig;
const claude = { ...config, OPENROUTER_MODEL: "anthropic/claude-haiku-5-5" } as AppConfig;

beforeEach(() => {
  options.length = 0;
  structuredOptions.length = 0;
  tracked.length = 0;
  events.length = 0;
  answer = { raw: {}, parsed: { ok: true } };
});

describe("the real model call", () => {
  it("uses temperature 0 and no token limit by default, and the run's values when given", async () => {
    await new OpenRouterCaller("run-1", recorder, budget, config).structured("step", z.object({ ok: z.boolean() }), "s", "u");
    await new OpenRouterCaller("run-2", recorder, budget, config, { temperature: 0.3, maxTokens: 4000 }).structured("step", z.object({ ok: z.boolean() }), "s", "u");
    expect(options).toEqual([
      { temperature: 0, maxTokens: undefined },
      { temperature: 0.3, maxTokens: 4000 },
    ]);
  });

  it("asks Claude for structured output (no forced tool call) and records the call under Anthropic", async () => {
    await new OpenRouterCaller("run-1", recorder, budget, claude).structured("step", z.object({ ok: z.boolean() }), "s", "u");
    expect(structuredOptions[0]).toMatchObject({ method: "jsonSchema", includeRaw: true });
    expect(tracked[0]).toMatchObject({ provider: "anthropic", model: "anthropic/claude-haiku-5-5" });
    // OpenRouter models keep the default method.
    await new OpenRouterCaller("run-1", recorder, budget, config).structured("step", z.object({ ok: z.boolean() }), "s", "u");
    expect(structuredOptions[1]).not.toHaveProperty("method");
    expect(tracked[1]).toMatchObject({ provider: "openrouter" });
  });

  it("keeps the first items of a list that is too long, and notes it", async () => {
    answer = { raw: {}, parsed: { companies: ["a", "b", "c", "d"] } };
    const result = await new OpenRouterCaller("run-1", recorder, budget, claude).structured("find", z.object({ companies: z.array(z.string()).max(2) }), "s", "u");
    expect(result).toEqual({ companies: ["a", "b"] });
    expect(events).toEqual([expect.objectContaining({ event: "answer.trimmed", detail: expect.objectContaining({ step: "find", cut: 2 }) })]);
  });

  it("reads the answer from the message when LangChain dropped it for a list too long", async () => {
    // What LangChain gives when its own schema check fails: parsed null, the JSON still in the message.
    answer = { raw: { content: [{ type: "text", text: '{"companies":["a","b","c"]}' }] }, parsed: null };
    const result = await new OpenRouterCaller("run-1", recorder, budget, claude).structured("find", z.object({ companies: z.array(z.string()).max(2) }), "s", "u");
    expect(result).toEqual({ companies: ["a", "b"] });
    expect(events).toEqual([expect.objectContaining({ event: "answer.trimmed", detail: expect.objectContaining({ step: "find", cut: 1 }) })]);
  });

  it("fails on an answer of the wrong shape, and when the model gave none", async () => {
    answer = { raw: {}, parsed: { ok: "yes" } };
    await expect(new OpenRouterCaller("run-1", recorder, budget, claude).structured("step", z.object({ ok: z.boolean() }), "s", "u")).rejects.toThrow(/did not match the expected shape/);
    answer = { raw: {}, parsed: null };
    await expect(new OpenRouterCaller("run-1", recorder, budget, claude).structured("step", z.object({ ok: z.boolean() }), "s", "u")).rejects.toThrow(/gave no answer/);
    // Text that is not JSON is no answer either; JSON of the wrong shape still fails the shape check.
    answer = { raw: { content: "I cannot help with that." }, parsed: null };
    await expect(new OpenRouterCaller("run-1", recorder, budget, claude).structured("step", z.object({ ok: z.boolean() }), "s", "u")).rejects.toThrow(/gave no answer/);
    answer = { raw: { content: '{"ok":"yes"}' }, parsed: null };
    await expect(new OpenRouterCaller("run-1", recorder, budget, claude).structured("step", z.object({ ok: z.boolean() }), "s", "u")).rejects.toThrow(/did not match the expected shape/);
    expect(events).toEqual([]);
  });
});

describe("keepWithinLimits", () => {
  const schema = z.object({
    figures: z.array(z.object({ name: z.string(), tags: z.array(z.string()).max(1) })).max(2),
    note: z.string(),
  });

  it("cuts nested lists to their maximum without changing the original", () => {
    const original = { figures: [{ name: "a", tags: ["x", "y"] }, { name: "b", tags: [] }, { name: "c", tags: [] }], note: "n" };
    const { value, cut } = keepWithinLimits(schema, original);
    expect(value).toEqual({ figures: [{ name: "a", tags: ["x"] }, { name: "b", tags: [] }], note: "n" });
    expect(cut).toBe(2);
    expect(original.figures).toHaveLength(3);
  });

  it("leaves a fitting answer alone and never fixes other problems", () => {
    const fits = { figures: [], note: "n" };
    expect(keepWithinLimits(schema, fits)).toEqual({ value: fits, cut: 0 });
    const wrong = { figures: [{ name: 1, tags: [] }, { name: "b", tags: [] }, { name: "c", tags: [] }], note: 5 };
    const { value, cut } = keepWithinLimits(schema, wrong);
    expect(cut).toBe(1);
    expect(schema.safeParse(value).success).toBe(false); // the wrong name and note stay for the shape check
  });
});
