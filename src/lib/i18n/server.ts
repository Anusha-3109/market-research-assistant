import { cookies } from "next/headers";
import { asLanguage, LANGUAGE_COOKIE, type Language } from "@/lib/i18n/languages";
import { translator, type Translate } from "@/lib/i18n/translate";

/** The language of this request, from its cookie (English when none is set). For server components. */
export async function requestLanguage(): Promise<Language> {
  return asLanguage((await cookies()).get(LANGUAGE_COOKIE)?.value);
}

export async function serverT(): Promise<Translate> {
  return translator(await requestLanguage());
}
