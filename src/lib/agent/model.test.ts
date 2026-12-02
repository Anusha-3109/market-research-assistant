import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { RunBudget } from "@/lib/agent/budget";
import type { AppConfig } from "@/lib/config";
import type { UsageRecorder } from "@/lib/usage/recorder";

const options: unknown[] = [];
vi.mock("@/lib/llm", () => ({
  createChatModel: (o: unknown) => {
    options.push(o);
    return { withStructuredOutput: () => ({ invoke: async () => ({ raw: {}, parsed: { ok: true } }) }) };
  },
}));
vi.mock("@/lib/usage/cost", () => ({ getModelPrice: async () => null, usageFromMessage: () => ({}) }));

const { OpenRouterCaller } = await import("./model");

const budget = { check: async () => undefined } as unknown as RunBudget;
const recorder = { track: async (_: unknown, work: () => Promise<unknown>) => ({ result: await work() }) } as unknown as UsageRecorder;
const config = { OPENROUTER_MODEL: "openai/gpt-4.1-mini", OPENROUTER_BASE_URL: "https://openrouter.test" } as AppConfig;

describe("the real model call", () => {
  it("uses temperature 0 and no token limit by default, and the run's values when given", async () => {
    options.length = 0;
    await new OpenRouterCaller("run-1", recorder, budget, config).structured("step", z.object({ ok: z.boolean() }), "s", "u");
    await new OpenRouterCaller("run-2", recorder, budget, config, { temperature: 0.3, maxTokens: 4000 }).structured("step", z.object({ ok: z.boolean() }), "s", "u");
    expect(options).toEqual([
      { temperature: 0, maxTokens: undefined },
      { temperature: 0.3, maxTokens: 4000 },
    ]);
  });
});
