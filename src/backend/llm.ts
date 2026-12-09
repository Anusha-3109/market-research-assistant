import { ChatAnthropic } from "@langchain/anthropic";
import { ChatOpenAI } from "@langchain/openai";
import { getConfig, requireSetting, type AppConfig } from "@/backend/config";

export interface ChatModelOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

/** Model ids that start with this go straight to Anthropic with ANTHROPIC_API_KEY, not through OpenRouter. */
export const ANTHROPIC_PREFIX = "anthropic/";

/** The most a Claude call may write (thinking included); Anthropic needs a limit on every call. */
export const CLAUDE_MAX_TOKENS = 16_000;

export function isAnthropicModel(model: string): boolean {
  return model.startsWith(ANTHROPIC_PREFIX);
}

/** The id Anthropic's API knows ("anthropic/claude-haiku-5-5" → "claude-haiku-5-5"). */
export function anthropicModelName(model: string): string {
  return model.slice(ANTHROPIC_PREFIX.length);
}

/**
 * A chat model. Claude models (ids starting with "anthropic/") are called
 * directly through Anthropic's API; every other model through OpenRouter,
 * which speaks the OpenAI API and adds the call's cost to the response's
 * usage block (see lib/usage/cost.ts).
 */
export function createChatModel(options: ChatModelOptions = {}, config: AppConfig = getConfig()): ChatOpenAI | ChatAnthropic {
  const model = options.model ?? config.OPENROUTER_MODEL;
  if (isAnthropicModel(model)) {
    return new ChatAnthropic({
      apiKey: requireSetting(config, "ANTHROPIC_API_KEY"),
      model: anthropicModelName(model),
      // No temperature: current Claude models refuse one (their thinking is always on).
      maxTokens: Math.min(options.maxTokens ?? CLAUDE_MAX_TOKENS, CLAUDE_MAX_TOKENS),
      maxRetries: 2,
      clientOptions: { timeout: 60_000 },
    });
  }
  return new ChatOpenAI({
    apiKey: requireSetting(config, "OPENROUTER_API_KEY"),
    model,
    temperature: options.temperature ?? 0,
    maxTokens: options.maxTokens,
    maxRetries: 2,
    timeout: 60_000,
    configuration: {
      baseURL: config.OPENROUTER_BASE_URL,
      defaultHeaders: { "X-Title": "Markavi" },
    },
  });
}
