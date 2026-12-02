import { answerStyle } from "@/lib/agent/answer-style";
import { chosenModel } from "@/lib/agent/models";
import { asLanguage, LANGUAGE_COOKIE } from "@/lib/i18n/languages";
import { accounts, requireUser, requireUserForChange } from "@/lib/server/auth";
import { errorResponse, readJson, settingsSchema } from "@/lib/server/http";

/** The account's settings: the model for new runs (the default until one is chosen), the language, and whether it is the owner. */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const store = await accounts();
    const saved = await store.settings(user.id);
    return Response.json({ model: chosenModel(saved.model), language: asLanguage(saved.language), ...answerStyle(saved), owner: await store.isOwner(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Saves the model, the language and/or how Ask answers. A model not on the list, another language, or an unknown tone or length is refused (400). */
export async function PATCH(request: Request) {
  try {
    const user = await requireUserForChange(request);
    const body = settingsSchema.parse(await readJson(request));
    const store = await accounts();
    await store.updateSettings(user.id, body);
    const saved = await store.settings(user.id);
    const language = asLanguage(saved.language);
    // The language also goes in a cookie, so pages show it before anything else is read.
    return Response.json(
      { model: chosenModel(saved.model), language, ...answerStyle(saved) },
      { headers: body.language ? { "Set-Cookie": `${LANGUAGE_COOKIE}=${language}; Path=/; Max-Age=31536000; SameSite=Lax` } : {} },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
