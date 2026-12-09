import { afterEach, describe, expect, it } from "vitest";
import { claudePrice, clearPriceCache, estimateCost, getModelPrice, usageFromMessage } from "@/backend/usage/cost";

afterEach(() => clearPriceCache());

describe("usageFromMessage", () => {
  it("uses the cost OpenRouter reported", () => {
    const usage = usageFromMessage({
      usage_metadata: { input_tokens: 12, output_tokens: 3 },
      response_metadata: {
        model_name: "openai/gpt-4.1-mini",
        usage: { prompt_tokens: 12, completion_tokens: 3, cost: 0.0000096 },
      },
    });
    expect(usage).toEqual({
      model: "openai/gpt-4.1-mini",
      inputTokens: 12,
      outputTokens: 3,
      costUsd: 0.0000096,
      costSource: "reported",
    });
  });

  it("estimates from token prices when no cost is reported", () => {
    const usage = usageFromMessage(
      { usage_metadata: { input_tokens: 1000, output_tokens: 500 }, response_metadata: {} },
      { prompt: 0.0000004, completion: 0.0000016 },
    );
    expect(usage.costSource).toBe("estimated");
    expect(usage.costUsd).toBeCloseTo(0.0012, 10);
  });

  it("marks the cost unknown when neither is available", () => {
    const usage = usageFromMessage({ usage_metadata: { input_tokens: 5, output_tokens: 1 } });
    expect(usage.costSource).toBe("unknown");
    expect(usage.costUsd).toBeNull();
  });

  it("reads token counts from the raw usage block as a fallback", () => {
    const usage = usageFromMessage({
      response_metadata: { usage: { prompt_tokens: 7, completion_tokens: 2, cost: "0.00001" } },
    });
    expect(usage.inputTokens).toBe(7);
    expect(usage.outputTokens).toBe(2);
    expect(usage.costUsd).toBe(0.00001);
  });
});

describe("estimateCost", () => {
  it("needs both token counts and a price", () => {
    expect(estimateCost(10, null, { prompt: 1, completion: 1 })).toBeNull();
    expect(estimateCost(10, 5, null)).toBeNull();
    expect(estimateCost(10, 5, { prompt: 2, completion: 3 })).toBe(35);
  });
});

describe("getModelPrice", () => {
  const listing = {
    data: [{ id: "openai/gpt-4.1-mini", pricing: { prompt: "0.0000004", completion: "0.0000016" } }],
  };

  it("reads a model's price from the model list", async () => {
    const fakeFetch = (async () => new Response(JSON.stringify(listing))) as typeof fetch;
    const price = await getModelPrice("openai/gpt-4.1-mini", "https://example.test", fakeFetch);
    expect(price).toEqual({ prompt: 0.0000004, completion: 0.0000016 });
  });

  it("returns null instead of failing when the list cannot be read", async () => {
    const failingFetch = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    expect(await getModelPrice("openai/gpt-4.1-mini", "https://example.test", failingFetch)).toBeNull();
  });

  it("returns null for a model that is not listed", async () => {
    const fakeFetch = (async () => new Response(JSON.stringify(listing))) as typeof fetch;
    expect(await getModelPrice("unknown/model", "https://example.test", fakeFetch)).toBeNull();
  });
});

describe("claudePrice", () => {
  it("prices Claude Haiku 5.5 per token, higher above 100k input tokens", () => {
    const base = claudePrice("anthropic/claude-haiku-5-5", 2_000)!;
    expect(estimateCost(1_000_000, 1_000_000, base)).toBeCloseTo(0.6, 10); // $0.10 + $0.50
    const above = claudePrice("anthropic/claude-haiku-5-5", 120_000)!;
    expect(estimateCost(1_000_000, 1_000_000, above)).toBeCloseTo(3.0, 10); // $0.50 + $2.50
  });

  it("gives no price for a Claude model it does not know, so the cost stays unknown", () => {
    expect(claudePrice("anthropic/claude-unknown", 10)).toBeNull();
    const usage = usageFromMessage({ usage_metadata: { input_tokens: 10, output_tokens: 2 }, response_metadata: {} }, claudePrice("anthropic/claude-unknown", 10));
    expect(usage).toMatchObject({ costUsd: null, costSource: "unknown" });
  });

  it("marks a Claude call's cost as estimated from its tokens", () => {
    const usage = usageFromMessage({ usage_metadata: { input_tokens: 1000, output_tokens: 200 }, response_metadata: {} }, claudePrice("anthropic/claude-haiku-5-5", 1000));
    expect(usage.costSource).toBe("estimated");
    expect(usage.costUsd).toBeCloseTo(1000 * 0.1e-6 + 200 * 0.5e-6, 12);
  });
});
