import { answerStyle } from "@/lib/agent/answer-style";
import { generationOf } from "@/lib/agent/generation";
import { AuthError } from "@/lib/auth/accounts";
import { chosenModel } from "@/lib/agent/models";
import { asLanguage, LANGUAGE_COOKIE } from "@/lib/i18n/languages";
import { accounts, requireUser, requireUserForChange } from "@/lib/server/auth";
import { errorResponse, readJson, settingsSchema } from "@/lib/server/http";

/** The account's settings: the model for new runs (the default until one is chosen), the language, how Ask answers, temperature and token limit, and whether it is the owner. */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const store = await accounts();
    const saved = await store.settings(user.id);
    return Response.json({ model: chosenModel(saved.model), language: asLanguage(saved.language), ...answerStyle(saved), ...generationOf(saved), owner: await store.isOwner(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Saves the model, the language, how Ask answers, and (the owner only) temperature and token limit.
 * A model not on the list, another language, an unknown tone or length, or a value out of range is refused (400);
 * temperature or token limit from another account is refused (403).
 */
export async function PATCH(request: Request) {
  try {
    const user = await requireUserForChange(request);
    const body = settingsSchema.parse(await readJson(request));
    const store = await accounts();
    if ((body.temperature !== undefined || body.maxTokens !== undefined) && !(await store.isOwner(user.id))) {
      throw new AuthError("Only the owner can change temperature and max tokens.", 403);
    }
    await store.updateSettings(user.id, body);
    const saved = await store.settings(user.id);
    const language = asLanguage(saved.language);
    // The language also goes in a cookie, so pages show it before anything else is read.
    return Response.json(
      { model: chosenModel(saved.model), language, ...answerStyle(saved), ...generationOf(saved) },
      { headers: body.language ? { "Set-Cookie": `${LANGUAGE_COOKIE}=${language}; Path=/; Max-Age=31536000; SameSite=Lax` } : {} },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
