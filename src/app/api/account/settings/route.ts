import { answerStyle } from "@/backend/agent/answer-style";
import { generationOf } from "@/backend/agent/generation";
import { AuthError } from "@/backend/auth/accounts";
import { chosenModel } from "@/backend/agent/models";
import { asLanguage, LANGUAGE_COOKIE } from "@/backend/i18n/languages";
import { getApp } from "@/backend/server/app";
import { accounts, requireUser, requireUserForChange } from "@/backend/server/auth";
import { learningOn, setLearning } from "@/backend/learning";
import { loadDisabledTools, saveDisabledTools } from "@/backend/sources/switches";
import { errorResponse, readJson, settingsSchema } from "@/backend/server/http";

/** Set by the owner for every account: the tools turned off and whether Ask learns from ratings. */
async function appWide() {
  const db = await getApp().db();
  return { disabledTools: await loadDisabledTools(db), learnFromRatings: await learningOn(db) };
}

/**
 * The account's settings: the model for new runs (the default until one is chosen), the language, how Ask answers,
 * temperature and token limit, whether it is the owner, and what the owner set for every account (tools off, learning).
 */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const store = await accounts();
    const saved = await store.settings(user.id);
    return Response.json({ model: chosenModel(saved.model), language: asLanguage(saved.language), ...answerStyle(saved), ...generationOf(saved), owner: await store.isOwner(user.id), ...(await appWide()) });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Saves the model, the language, how Ask answers, and (the owner only) temperature and token limit.
 * A model not on the list, another language, an unknown tone or length, or a value out of range is refused (400);
 * temperature, token limit, tool switches or learning from another account are refused (403). Turning off every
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
    const { disabledTools, learnFromRatings, ...accountChanges } = body;
    if (disabledTools !== undefined && !(await store.isOwner(user.id))) throw new AuthError("Only the owner can turn tools on and off.", 403);
    if (learnFromRatings !== undefined && !(await store.isOwner(user.id))) throw new AuthError("Only the owner can turn learning from ratings on and off.", 403);
    const db = await getApp().db();
    if (disabledTools !== undefined) await saveDisabledTools(db, disabledTools); // checked before anything is saved
    if (learnFromRatings !== undefined) await setLearning(db, learnFromRatings);
    await store.updateSettings(user.id, accountChanges);
    const saved = await store.settings(user.id);
    const language = asLanguage(saved.language);
    // The language also goes in a cookie, so pages show it before anything else is read.
    return Response.json(
      { model: chosenModel(saved.model), language, ...answerStyle(saved), ...generationOf(saved), ...(await appWide()) },
      { headers: body.language ? { "Set-Cookie": `${LANGUAGE_COOKIE}=${language}; Path=/; Max-Age=31536000; SameSite=Lax` } : {} },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
