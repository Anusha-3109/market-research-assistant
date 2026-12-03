import type { z } from "zod";
import { getConfig, type AppConfig } from "@/lib/config";
import { createChatModel } from "@/lib/llm";
import { TESTED_GENERATION, type Generation } from "@/lib/agent/generation";
import type { RunBudget } from "@/lib/agent/budget";
import { getModelPrice, usageFromMessage } from "@/lib/usage/cost";
import type { UsageRecorder } from "@/lib/usage/recorder";
import { inReportLanguage } from "@/lib/agent/prompts";
import type { Language } from "@/lib/i18n/languages";

/**
 * How the workflows ask the model for a structured answer. One interface, so
 * tests can replace the model with scripted answers.
 */
export interface ModelCaller {
  structured<S extends z.ZodType>(step: string, schema: S, system: string, user: string): Promise<z.infer<S>>;
}

/** A caller whose report text is written in the run's language (prompts.ts, inReportLanguage); English leaves it as it is. */
export function inLanguage(caller: ModelCaller, language: Language): ModelCaller {
  if (language === "en") return caller;
  return { structured: (step, schema, system, user) => caller.structured(step, schema, inReportLanguage(system, language), user) };
}

/** The real model through OpenRouter: checks the budget, records usage, returns checked JSON. */
export class OpenRouterCaller implements ModelCaller {
  constructor(
    private readonly runId: string,
    private readonly recorder: UsageRecorder,
    private readonly budget: RunBudget,
    private readonly config: AppConfig = getConfig(),
    private readonly generation: Generation = TESTED_GENERATION,
  ) {}

  async structured<S extends z.ZodType>(step: string, schema: S, system: string, user: string): Promise<z.infer<S>> {
    await this.budget.check("model");
    const model = createChatModel({ temperature: this.generation.temperature, maxTokens: this.generation.maxTokens ?? undefined }, this.config).withStructuredOutput(schema as never, {
      name: step.replace(/[^a-zA-Z0-9_]/g, "_"),
      includeRaw: true,
    });
    const { result } = await this.recorder.track(
      { runId: this.runId, step, kind: "model", provider: "openrouter", model: this.config.OPENROUTER_MODEL },
      () =>
        model.invoke([
          { role: "system", content: system },
          { role: "user", content: user },
        ]) as Promise<{ raw: Parameters<typeof usageFromMessage>[0]; parsed: unknown }>,
      async ({ raw }) => usageFromMessage(raw, await getModelPrice(this.config.OPENROUTER_MODEL, this.config.OPENROUTER_BASE_URL)),
    );
    const parsed = schema.safeParse(result.parsed);
    if (!parsed.success) {
      throw new Error(`The model's answer for "${step}" did not match the expected shape: ${parsed.error.issues[0]?.message ?? "unknown"}`);
    }
    return parsed.data;
  }
}
