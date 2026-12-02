/**
 * How Ask words its answers: a tone and a length, chosen in Settings. Only the
 * wording changes; the rules (only the report's facts, a source marker on every
 * fact, no figures the facts do not state) and the code checks stay the same.
 * Only these fixed choices exist, so no free text from a user reaches the prompt.
 */

export const TONES = ["neutral", "friendly", "formal"] as const;
export const LENGTHS = ["short", "balanced", "detailed"] as const;
export type Tone = (typeof TONES)[number];
export type Length = (typeof LENGTHS)[number];
export interface AnswerStyle {
  tone: Tone;
  length: Length;
}

/** The default, also used by the evaluation, so its Ask scores stay comparable. */
export const DEFAULT_STYLE: AnswerStyle = { tone: "neutral", length: "balanced" };

export const isTone = (v: unknown): v is Tone => typeof v === "string" && (TONES as readonly string[]).includes(v);
export const isLength = (v: unknown): v is Length => typeof v === "string" && (LENGTHS as readonly string[]).includes(v);

/** A saved style, with the default for anything missing or no longer offered. */
export function answerStyle(saved: { tone?: string | null; length?: string | null }): AnswerStyle {
  return { tone: isTone(saved.tone) ? saved.tone : DEFAULT_STYLE.tone, length: isLength(saved.length) ? saved.length : DEFAULT_STYLE.length };
}

const TONE_TEXT: Record<Tone, string> = {
  neutral: "Write plainly and neutrally.",
  friendly: "Write in a warm, friendly and encouraging way, as a helpful colleague would.",
  formal: "Write in a formal, precise business style.",
};

const LENGTH_TEXT: Record<Length, string> = {
  short: "Answer in one or two sentences.",
  balanced: "Answer in a few sentences.",
  detailed: "Answer in a short paragraph that covers every fact relevant to the question, without adding figures or calculations the facts do not state.",
};

/** The wording instruction added at the end of Ask's rules. */
export function styleInstruction(style: AnswerStyle): string {
  return `${TONE_TEXT[style.tone]} ${LENGTH_TEXT[style.length]}`;
}
