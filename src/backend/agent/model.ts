import type { z } from "zod";
import { getConfig, type AppConfig } from "@/backend/config";
import { getDatabase } from "@/backend/db";
import { noteEvent } from "@/backend/events";
import { createChatModel, isAnthropicModel } from "@/backend/llm";
import { TESTED_GENERATION, type Generation } from "@/backend/agent/generation";
import type { RunBudget } from "@/backend/agent/budget";
import { claudePrice, getModelPrice, usageFromMessage } from "@/backend/usage/cost";
import type { UsageRecorder } from "@/backend/usage/recorder";
import { inReportLanguage } from "@/backend/agent/prompts";
import type { Language } from "@/backend/i18n/languages";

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

/**
 * The JSON object a structured answer's message holds as text (Claude's structured output), or
 * null when it has none or the text is not JSON. Only read when LangChain did not parse it.
 */
export function jsonOfMessage(raw: unknown): unknown {
  const content = (raw as { content?: unknown } | null)?.content;
  const text =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content.map((block) => (block && typeof block === "object" && (block as { type?: unknown }).type === "text" ? String((block as { text?: unknown }).text ?? "") : "")).join("")
        : "";
  if (!text.trim()) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Keeps an answer within the schema's list limits: a list longer than allowed
 * keeps its first items (Claude's structured output does not enforce a list's
 * maximum, so a step may get 14 companies where 12 are allowed). Fewer items
 * never adds a fact; anything else that does not fit is left for the shape check.
 */
export function keepWithinLimits<S extends z.ZodType>(schema: S, value: unknown): { value: unknown; cut: number } {
  let current = value;
  let cut = 0;
  for (let round = 0; round < 20; round++) {
    const result = schema.safeParse(current);
    if (result.success) break;
    const tooLong = result.error.issues.filter(
      (i) => i.code === "too_big" && (i as { origin?: string }).origin === "array" && typeof (i as { maximum?: unknown }).maximum === "number",
    );
    if (tooLong.length === 0) break;
    if (current === value) current = structuredClone(value);
    let changed = false;
    for (const issue of tooLong) {
      let parent: unknown = current;
      for (const key of issue.path.slice(0, -1)) parent = (parent as Record<PropertyKey, unknown> | undefined)?.[key as PropertyKey];
      const last = issue.path[issue.path.length - 1];
      const holder = parent as Record<PropertyKey, unknown> | undefined;
      const list = issue.path.length === 0 ? current : holder?.[last as PropertyKey];
      const max = Number((issue as { maximum?: unknown }).maximum);
      if (!Array.isArray(list) || list.length <= max) continue;
      cut += list.length - max;
      if (issue.path.length === 0) current = list.slice(0, max);
      else holder![last as PropertyKey] = list.slice(0, max);
      changed = true;
    }
    if (!changed) break;
  }
  return { value: current, cut };
}

/**
 * The real model: checks the budget, records usage, returns checked JSON.
 * Claude models ("anthropic/...") go straight to Anthropic with structured
 * outputs (their thinking is always on, so they refuse forced tool calls and a
 * temperature); every other model goes through OpenRouter.
 */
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
    const modelId = this.config.OPENROUTER_MODEL;
    const claude = isAnthropicModel(modelId);
    const model = createChatModel({ temperature: this.generation.temperature, maxTokens: this.generation.maxTokens ?? undefined }, this.config).withStructuredOutput(schema as never, {
      name: step.replace(/[^a-zA-Z0-9_]/g, "_"),
      includeRaw: true,
      ...(claude ? { method: "jsonSchema" as const } : {}),
    });
    const { result } = await this.recorder.track(
      { runId: this.runId, step, kind: "model", provider: claude ? "anthropic" : "openrouter", model: modelId },
      () =>
        model.invoke([
          { role: "system", content: system },
          { role: "user", content: user },
        ]) as Promise<{ raw: Parameters<typeof usageFromMessage>[0]; parsed: unknown }>,
      async ({ raw }) =>
        usageFromMessage(raw, claude ? claudePrice(modelId, raw.usage_metadata?.input_tokens ?? null) : await getModelPrice(modelId, this.config.OPENROUTER_BASE_URL)),
    );
    // LangChain sets parsed to null when the answer does not pass the schema, also when only a list is
    // too long; the answer itself is then read from the message, so a list too long is shortened below.
    const answer = result.parsed ?? jsonOfMessage(result.raw);
    if (answer == null) {
      throw new Error(`The model gave no answer for "${step}" (it may have declined).`);
    }
    const fitted = keepWithinLimits(schema, answer);
    if (fitted.cut > 0) {
      noteEvent(getDatabase(), { level: "warn", event: "answer.trimmed", message: `Kept the first items of a list that was too long (${step})`, detail: { runId: this.runId, step, model: modelId, cut: fitted.cut } });
    }
    const parsed = schema.safeParse(fitted.value);
    if (!parsed.success) {
      throw new Error(`The model's answer for "${step}" did not match the expected shape: ${parsed.error.issues[0]?.message ?? "unknown"}`);
    }
    return parsed.data;
  }
}
