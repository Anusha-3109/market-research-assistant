/**
 * Temperature and the token limit per model call. The owner may change them in
 * Settings, Admin, for their own runs; everyone else always gets the tested values,
 * which the evaluation was measured with. Each run keeps the values it was started
 * with, and Ask about its report uses the same ones.
 */
export interface Generation {
  /** 0 to 1 in steps of 0.1. */
  temperature: number;
  /** null: no limit beyond the model's own. */
  maxTokens: number | null;
}

export const TESTED_GENERATION: Generation = { temperature: 0, maxTokens: null };

/** The token limits on offer; anything else is refused. Low enough to matter, high enough for a normal step. */
export const MAX_TOKEN_CHOICES = [8000, 4000, 2000] as const;

/** Models that ignore temperature (reasoning models; from OpenRouter's supported parameters). */
const NO_TEMPERATURE = new Set(["openai/gpt-5.4-mini"]);

/** Claude models ("anthropic/...", llm.ts) refuse a temperature, so none is sent. */
export function supportsTemperature(model: string): boolean {
  return !NO_TEMPERATURE.has(model) && !model.startsWith("anthropic/");
}

export function isTemperature(v: unknown): v is number {
  return typeof v === "number" && v >= 0 && v <= 1 && Math.abs(v * 10 - Math.round(v * 10)) < 1e-9;
}

export function isMaxTokens(v: unknown): v is number | null {
  return v === null || (MAX_TOKEN_CHOICES as readonly unknown[]).includes(v);
}

/** Saved values as a Generation; a missing or unknown value is the tested one. */
export function generationOf(saved: { temperature?: unknown; maxTokens?: unknown }): Generation {
  const t = saved.temperature == null ? null : Number(saved.temperature);
  const m = saved.maxTokens == null ? null : Number(saved.maxTokens);
  return {
    temperature: isTemperature(t) ? Math.round(t * 10) / 10 : TESTED_GENERATION.temperature,
    maxTokens: isMaxTokens(m) ? m : TESTED_GENERATION.maxTokens,
  };
}

export function isTested(g: Generation): boolean {
  return g.temperature === TESTED_GENERATION.temperature && g.maxTokens === TESTED_GENERATION.maxTokens;
}
