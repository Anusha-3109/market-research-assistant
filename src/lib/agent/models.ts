/**
 * The models a user may choose for a research run. Only these are accepted:
 * the choice comes from this list in code, never as free text, so nobody can
 * make the app call an expensive or untested model. Each is allowed by the
 * account's OpenRouter guardrail (npm run check:models).
 */
export const AGENT_MODELS = [
  { id: "openai/gpt-4.1-mini", label: "GPT-4.1 mini", company: "OpenAI" },
  { id: "openai/gpt-4o-mini", label: "GPT-4o mini", company: "OpenAI" },
  { id: "openai/gpt-5.4-mini", label: "GPT-5.4 mini", company: "OpenAI" },
  { id: "google/gemini-3.8-flash", label: "Gemini 3.8 Flash", company: "Google" },
  // Not offered, after their evaluation rounds (eval/results/):
  // - Claude Haiku 5.5: 3 of 5 runs failed; it returned more items than a step allows
  //   (over 12 companies), and the app refuses such an answer.
  // - Mistral Large 4: 5 of 5 runs failed; its answers through OpenRouter took longer than
  //   the 60 seconds (and two retries) a model call may take.
] as const;

export type AgentModelId = (typeof AGENT_MODELS)[number]["id"];

/** The model used when none is chosen, and for runs saved before a model was recorded. */
export const DEFAULT_AGENT_MODEL: AgentModelId = "openai/gpt-4.1-mini";

export function isAgentModel(id: unknown): id is AgentModelId {
  return typeof id === "string" && AGENT_MODELS.some((m) => m.id === id);
}

/** The model for a new run from a user's choice (already checked against the list), or the default. */
export function chosenModel(id: string | null | undefined): AgentModelId {
  return isAgentModel(id) ? id : DEFAULT_AGENT_MODEL;
}

/**
 * The model a run uses: the one saved with it, as saved. Only code sets it (the web app
 * after checking the user's choice against the list; scripts such as the evaluation with
 * the configured model, which may be one not offered to users). Runs made before models
 * were saved used the default.
 */
export function modelOfRun(saved: string | null | undefined): string {
  return saved || DEFAULT_AGENT_MODEL;
}

export function modelLabel(id: string): string {
  const m = AGENT_MODELS.find((x) => x.id === id);
  return m ? `${m.label} (${m.company})` : id;
}
