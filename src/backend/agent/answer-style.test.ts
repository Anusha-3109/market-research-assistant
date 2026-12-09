import { describe, expect, it } from "vitest";
import { answerStyle, DEFAULT_STYLE, LENGTHS, styleInstruction, TONES } from "./answer-style";

describe("how Ask answers", () => {
  it("is neutral and balanced until the user chooses, also for a value that is no longer offered", () => {
    expect(answerStyle({})).toEqual(DEFAULT_STYLE);
    expect(answerStyle({ tone: null, length: null })).toEqual({ tone: "neutral", length: "balanced" });
    expect(answerStyle({ tone: "sarcastic", length: "essay" })).toEqual({ tone: "neutral", length: "balanced" });
    expect(answerStyle({ tone: "formal", length: "short" })).toEqual({ tone: "formal", length: "short" });
  });

  it("gives a different instruction for every choice", () => {
    const all = TONES.flatMap((tone) => LENGTHS.map((length) => styleInstruction({ tone, length })));
    expect(new Set(all).size).toBe(TONES.length * LENGTHS.length);
    expect(styleInstruction(DEFAULT_STYLE)).toBe("Write plainly and neutrally. Answer in a few sentences.");
  });

  it("never invites the model to add figures, even for detailed answers", () => {
    expect(styleInstruction({ tone: "friendly", length: "detailed" })).toMatch(/without adding figures or calculations the facts do not state/);
  });
});
