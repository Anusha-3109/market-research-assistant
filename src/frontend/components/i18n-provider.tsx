"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { LANGUAGE_COOKIE, type Language } from "@/backend/i18n/languages";
import { translator, type Translate } from "@/backend/i18n/translate";

interface I18n {
  language: Language;
  t: Translate;
  setLanguage: (language: Language) => Promise<void>;
}

const I18nContext = createContext<I18n>({ language: "en", t: translator("en"), setLanguage: async () => undefined });

/**
 * The language for every client component. It starts with the language the
 * server read from the cookie, so the first paint is already in that language.
 */
export function I18nProvider({ initial, children }: { initial: Language; children: React.ReactNode }) {
  const router = useRouter();
  const [language, setState] = useState<Language>(initial);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = useCallback(
    async (next: Language) => {
      setState(next);
      document.cookie = `${LANGUAGE_COOKIE}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
      // Saved with the account when signed in (ignored on the sign-in page, where there is no account yet).
      await fetch("/api/account/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ language: next }) }).catch(() => undefined);
      router.refresh(); // server-rendered parts in the new language too
    },
    [router],
  );

  const value = useMemo(() => ({ language, t: translator(language), setLanguage }), [language, setLanguage]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}

export function useT(): Translate {
  return useContext(I18nContext).t;
}
