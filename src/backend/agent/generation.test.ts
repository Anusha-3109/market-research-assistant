import { describe, expect, it } from "vitest";
import { generationOf, isMaxTokens, isTemperature, isTested, supportsTemperature, TESTED_GENERATION } from "./generation";

describe("temperature and max tokens", () => {
  it("are the tested values (0, no limit) when nothing or something unknown is saved", () => {
    expect(generationOf({})).toEqual(TESTED_GENERATION);
    expect(generationOf({ temperature: null, maxTokens: null })).toEqual({ temperature: 0, maxTokens: null });
    expect(generationOf({ temperature: 7, maxTokens: 123 })).toEqual({ temperature: 0, maxTokens: null });
    expect(generationOf({ temperature: 0.3, maxTokens: 4000 })).toEqual({ temperature: 0.3, maxTokens: 4000 });
    expect(isTested(generationOf({}))).toBe(true);
    expect(isTested({ temperature: 0.3, maxTokens: null })).toBe(false);
  });

  it("accept only 0 to 1 in steps of 0.1, and the listed token limits", () => {
    for (const ok of [0, 0.1, 0.3, 0.7, 1]) expect(isTemperature(ok)).toBe(true);
    for (const bad of [-0.1, 1.1, 0.15, Number.NaN, "0.3", null]) expect(isTemperature(bad)).toBe(false);
    for (const ok of [null, 2000, 4000, 8000]) expect(isMaxTokens(ok)).toBe(true);
    for (const bad of [0, 1000, 3000, 100000, "4000", undefined]) expect(isMaxTokens(bad)).toBe(false);
  });

  it("know which offered model ignores temperature", () => {
    expect(supportsTemperature("openai/gpt-4.1-mini")).toBe(true);
    expect(supportsTemperature("google/gemini-3.8-flash")).toBe(true);
    expect(supportsTemperature("openai/gpt-5.4-mini")).toBe(false);
    expect(supportsTemperature("anthropic/claude-haiku-5-5")).toBe(false);
  });
});
