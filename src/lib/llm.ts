import { ChatOpenAI } from "@langchain/openai";
import { getConfig, requireSetting, type AppConfig } from "@/lib/config";

export interface ChatModelOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

/**
 * A chat model reached through OpenRouter, which speaks the OpenAI API.
 * OpenRouter adds the call's cost to the response's usage block, which the
 * usage record reads (see lib/usage/cost.ts).
 */
export function createChatModel(
  options: ChatModelOptions = {},
  config: AppConfig = getConfig(),
): ChatOpenAI {
  return new ChatOpenAI({
    apiKey: requireSetting(config, "OPENROUTER_API_KEY"),
    model: options.model ?? config.OPENROUTER_MODEL,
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
