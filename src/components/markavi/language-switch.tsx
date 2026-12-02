"use client";

import { useI18n } from "@/components/i18n-provider";
import { LANGUAGES } from "@/lib/i18n/languages";
import { cn } from "@/lib/utils";

/** EN | DE at the top right. Saved with the account (and in a cookie, so pages start in it). */
export function LanguageSwitch({ className }: { className?: string }) {
  const { language, setLanguage, t } = useI18n();
  return (
    <div role="group" aria-label={t("lang.label")} className={cn("inline-flex overflow-hidden rounded-md border text-xs", className)}>
      {LANGUAGES.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={language === l}
          title={t(l === "en" ? "lang.en" : "lang.de")}
          onClick={() => language !== l && setLanguage(l)}
          className={cn(
            "px-2 py-1.5 font-medium uppercase first:border-r",
            language === l ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-card text-muted-foreground hover:text-foreground",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
