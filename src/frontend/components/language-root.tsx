import { I18nProvider } from "@/frontend/components/i18n-provider";
import { requestLanguage } from "@/backend/i18n/server";

/** Reads the language from the request's cookie, so every page is rendered in it from the start. */
export async function LanguageRoot({ children }: { children: React.ReactNode }) {
  return <I18nProvider initial={await requestLanguage()}>{children}</I18nProvider>;
}
