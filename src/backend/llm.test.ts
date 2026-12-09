import { ChatAnthropic } from "@langchain/anthropic";
import { ChatOpenAI } from "@langchain/openai";
import { describe, expect, it } from "vitest";
import { MissingSettingError, type AppConfig } from "@/backend/config";
import { anthropicModelName, CLAUDE_MAX_TOKENS, createChatModel, isAnthropicModel } from "@/backend/llm";

// Made-up keys: no call is made, only the clients are built.
const config = {
  OPENROUTER_API_KEY: "test-openrouter",
  OPENROUTER_BASE_URL: "https://openrouter.test",
  OPENROUTER_MODEL: "openai/gpt-4.1-mini",
  ANTHROPIC_API_KEY: "test-anthropic",
} as AppConfig;

describe("createChatModel", () => {
  it("sends Claude models straight to Anthropic, without a temperature and with a token limit", () => {
    const model = createChatModel({ model: "anthropic/claude-haiku-5-5", temperature: 0.3 }, config);
    expect(model).toBeInstanceOf(ChatAnthropic);
    const claude = model as ChatAnthropic;
    expect(claude.model).toBe("claude-haiku-5-5");
    expect(claude.temperature).toBeUndefined();
    expect(claude.maxTokens).toBe(CLAUDE_MAX_TOKENS);
    // A smaller limit from the run's settings is kept; a larger one is capped.
    expect((createChatModel({ model: "anthropic/claude-haiku-5-5", maxTokens: 4000 }, config) as ChatAnthropic).maxTokens).toBe(4000);
    expect((createChatModel({ model: "anthropic/claude-haiku-5-5", maxTokens: 64_000 }, config) as ChatAnthropic).maxTokens).toBe(CLAUDE_MAX_TOKENS);
  });

  it("sends every other model through OpenRouter", () => {
    expect(createChatModel({}, config)).toBeInstanceOf(ChatOpenAI);
    expect(createChatModel({}, { ...config, OPENROUTER_MODEL: "anthropic/claude-haiku-5-5" })).toBeInstanceOf(ChatAnthropic);
  });

  it("refuses a Claude model without the Anthropic key, naming the setting", () => {
    expect(() => createChatModel({ model: "anthropic/claude-haiku-5-5" }, { ...config, ANTHROPIC_API_KEY: undefined })).toThrow(MissingSettingError);
    expect(() => createChatModel({ model: "anthropic/claude-haiku-5-5" }, { ...config, ANTHROPIC_API_KEY: undefined })).toThrow(/ANTHROPIC_API_KEY/);
  });

  it("knows a Claude model id by its prefix", () => {
    expect(isAnthropicModel("anthropic/claude-haiku-5-5")).toBe(true);
    expect(isAnthropicModel("openai/gpt-4.1-mini")).toBe(false);
    expect(anthropicModelName("anthropic/claude-haiku-5-5")).toBe("claude-haiku-5-5");
  });
});
