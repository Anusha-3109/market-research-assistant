import { answerStyle } from "@/lib/agent/answer-style";
import { generationOf } from "@/lib/agent/generation";
import { AuthError } from "@/lib/auth/accounts";
import { chosenModel } from "@/lib/agent/models";
import { asLanguage, LANGUAGE_COOKIE } from "@/lib/i18n/languages";
import { getApp } from "@/lib/server/app";
import { accounts, requireUser, requireUserForChange } from "@/lib/server/auth";
import { loadDisabledTools, saveDisabledTools } from "@/lib/sources/switches";
import { errorResponse, readJson, settingsSchema } from "@/lib/server/http";

/**
 * The account's settings: the model for new runs (the default until one is chosen), the language, how Ask answers,
 * temperature and token limit, whether it is the owner, and the tools the owner turned off (the same for every account).
 */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const store = await accounts();
    const saved = await store.settings(user.id);
    return Response.json({ model: chosenModel(saved.model), language: asLanguage(saved.language), ...answerStyle(saved), ...generationOf(saved), owner: await store.isOwner(user.id), disabledTools: await loadDisabledTools(await getApp().db()) });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Saves the model, the language, how Ask answers, and (the owner only) temperature and token limit.
 * A model not on the list, another language, an unknown tone or length, or a value out of range is refused (400);
 * temperature, token limit or tool switches from another account are refused (403). Turning off every
 * search tool is refused (400).
 */
export async function PATCH(request: Request) {
  try {
    const user = await requireUserForChange(request);
    const body = settingsSchema.parse(await readJson(request));
    const store = await accounts();
    if ((body.temperature !== undefined || body.maxTokens !== undefined) && !(await store.isOwner(user.id))) {
      throw new AuthError("Only the owner can change temperature and max tokens.", 403);
    }
    const { disabledTools, ...accountChanges } = body;
    if (disabledTools !== undefined && !(await store.isOwner(user.id))) throw new AuthError("Only the owner can turn tools on and off.", 403);
    const db = await getApp().db();
    if (disabledTools !== undefined) await saveDisabledTools(db, disabledTools); // checked before anything is saved
    await store.updateSettings(user.id, accountChanges);
    const saved = await store.settings(user.id);
    const language = asLanguage(saved.language);
    // The language also goes in a cookie, so pages show it before anything else is read.
    return Response.json(
      { model: chosenModel(saved.model), language, ...answerStyle(saved), ...generationOf(saved), disabledTools: await loadDisabledTools(db) },
      { headers: body.language ? { "Set-Cookie": `${LANGUAGE_COOKIE}=${language}; Path=/; Max-Age=31536000; SameSite=Lax` } : {} },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
