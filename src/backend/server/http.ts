import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { AGENT_MODELS, isAgentModel } from "@/backend/agent/models";
import { LENGTHS, TONES } from "@/backend/agent/answer-style";
import { isMaxTokens, isTemperature, MAX_TOKEN_CHOICES } from "@/backend/agent/generation";
import { LANGUAGES } from "@/backend/i18n/languages";
import { QuestionError } from "@/backend/agent/ask";
import { ALL_REASONS, COMMENT_LIMIT, RatingError } from "@/backend/feedback";
import { TOOLS, ToolSwitchError } from "@/backend/sources/switches";
import { AuthError } from "@/backend/auth/accounts";
import { LimitReachedError } from "@/backend/agent/budget";
import { RunNotFoundError, RunStateError } from "@/backend/agent/runner";
import { InputError } from "@/backend/agent/validate-input";
import { describeError } from "@/backend/usage/recorder";
import { noteEvent, refusalReasons } from "@/backend/events";
import { getApp } from "@/backend/server/app";

/** Who made the request and which route answered, for the event record (Settings, Admin). */
export interface ErrorContext {
  userId?: string | null;
  route?: string;
}

/**
 * Turns an error into an HTTP answer with a message a person can act on. Never returns a stack or a key.
 * Refused input, a reached limit and an unexpected error are also recorded as events (never the input itself).
 */
export function errorResponse(error: unknown, ctx: ErrorContext = {}): Response {
  // Next's own signals (e.g. "render this at request time, not at build") are not errors: let them through.
  unstable_rethrow(error);
  if (error instanceof AuthError && error.status === 429) {
    noteEvent(getApp().db(), { level: "warn", event: "limit.hit", message: `A limit was reached (${ctx.route ?? "sign-in"})`, userId: ctx.userId, detail: { route: ctx.route ?? "sign-in" } });
  }
  if (error instanceof InputError) {
    noteEvent(getApp().db(), { level: "info", event: "input.refused", message: "The input check refused a request", userId: ctx.userId, detail: { route: ctx.route, reasons: refusalReasons(error.problems) } });
  }
  if (error instanceof AuthError) return Response.json({ error: error.message, ...(error.problems.length ? { problems: error.problems } : {}) }, { status: error.status });
  if (error instanceof InputError) return Response.json({ error: "Please check your input.", problems: error.problems }, { status: 400 });
  if (error instanceof QuestionError) return Response.json({ error: error.message }, { status: 400 });
  if (error instanceof RatingError) return Response.json({ error: error.message }, { status: 400 });
  if (error instanceof ToolSwitchError) return Response.json({ error: error.message }, { status: 400 });
  if (error instanceof z.ZodError) return Response.json({ error: "The request was not understood.", problems: error.issues.map((i) => i.message) }, { status: 400 });
  if (error instanceof RunNotFoundError) return Response.json({ error: "This run does not exist." }, { status: 404 });
  if (error instanceof RunStateError) return Response.json({ error: error.message }, { status: 409 });
  if (error instanceof LimitReachedError) return Response.json({ error: "The question limit for this report has been reached." }, { status: 429 });
  noteEvent(getApp().db(), { level: "error", event: "api.error", message: describeError(error), userId: ctx.userId, detail: { route: ctx.route } });
  return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

/** Reads a JSON body, at most 20 KB. */
export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > 20_000) throw new z.ZodError([{ code: "custom", message: "The request is too large.", path: [] }]);
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new z.ZodError([{ code: "custom", message: "The request is not valid JSON.", path: [] }]);
  }
}

// ---------------------------------------------------------- request shapes

/** A model from the list in code (models.ts); anything else is refused. Optional: the default is used. */
const agentModel = z
  .string()
  .refine(isAgentModel, { message: `Choose one of the offered models: ${AGENT_MODELS.map((m) => m.label).join(", ")}.` })
  .optional();

export const startSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("market"), input: z.object({ product: z.string(), country: z.string() }), model: agentModel }),
  z.object({ mode: z.literal("deep_dive"), input: z.object({ company: z.string(), market: z.string() }), model: agentModel }),
]);

const short = z.string().max(200);
const relationshipType = z.enum(["competitor", "partner", "supplier", "customer"]);

/** The user's decision at a pause: a review (either mode) or the approval to save. */
export const decisionSchema = z.union([
  z.object({ save: z.boolean(), title: short.optional() }).strict(),
  z
    .object({
      action: z.enum(["approve", "cancel"]),
      remove: z.array(z.union([short, z.number().int().min(0).max(200)])).max(50).optional(),
      add: z.array(z.union([z.object({ name: short, website: short.nullable().optional() }), short])).max(10).optional(),
      relabel: z.array(z.object({ index: z.number().int().min(0).max(200), type: relationshipType })).max(50).optional(),
    })
    .strict(),
]);

export const askSchema = z.object({ question: z.string() });

/** A rating: the saved report ("report") or an Ask answer's ID; reasons from the lists in feedback.ts; a short comment. */
export const ratingSchema = z
  .object({
    target: z.string().min(1).max(100),
    rating: z.enum(["up", "down"]).nullable(),
    reasons: z.array(z.enum(ALL_REASONS)).max(ALL_REASONS.length).optional(),
    comment: z.string().max(COMMENT_LIMIT).nullable().optional(),
  })
  .strict();

const field = z.string().max(300);
export const signUpSchema = z.object({ email: field, password: field, inviteCode: field.optional() }).strict();
export const signInSchema = z.object({ email: field, password: field }).strict();
export const changePasswordSchema = z.object({ currentPassword: field, newPassword: field }).strict();
/** Account settings: only a model on the list and a language the app has. */
export const settingsSchema = z
  .object({
    model: z.string().refine(isAgentModel, { message: `Choose one of the offered models: ${AGENT_MODELS.map((m) => m.label).join(", ")}.` }).optional(),
    language: z.enum(LANGUAGES).optional(),
    tone: z.enum(TONES).optional(),
    length: z.enum(LENGTHS).optional(),
    // The owner only (checked in the route): temperature 0 to 1 in steps of 0.1, and a token limit on the list or none.
    temperature: z.number().refine(isTemperature, { message: "Temperature must be between 0 and 1, in steps of 0.1." }).optional(),
    maxTokens: z.union([z.null(), z.number()]).refine(isMaxTokens, { message: `Max tokens must be one of ${MAX_TOKEN_CHOICES.join(", ")}, or no limit.` }).optional(),
    // The owner only (checked in the route): the tools turned off for every account's new runs.
    disabledTools: z.array(z.enum(TOOLS)).max(TOOLS.length).optional(),
    // The owner only (checked in the route): whether Ask learns from every account's ratings.
    learnFromRatings: z.boolean().optional(),
  })
  .strict();
export const forgotPasswordSchema = z.object({ email: field }).strict();
export const resetPasswordSchema = z.object({ token: field, password: field }).strict();
export const deleteAccountSchema = z.object({ password: field, confirm: z.literal("DELETE") }).strict();
