"use client";

import { Check, ChevronDown, Languages } from "lucide-react";
import { useEffect, useRef } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import { LANGUAGES, NATIVE_NAMES } from "@/backend/i18n/languages";
import { cn } from "@/frontend/lib/utils";

/**
 * The language menu at the top right: the current language's code, and a list
 * of every language in its own name. Saved with the account (and in a cookie,
 * so pages start in it). Built like the download menu.
 */
export function LanguageSwitch({ className }: { className?: string }) {
  const { language, setLanguage, t } = useI18n();
  const menu = useRef<HTMLDetailsElement>(null);

  // Close on a click outside or Escape, like other menus.
  useEffect(() => {
    const close = (e: Event) => {
      const el = menu.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  return (
    <details ref={menu} className={cn("relative", className)}>
      <summary
        aria-label={`${t("lang.label")}: ${NATIVE_NAMES[language]}`}
        title={t("lang.label")}
        className="flex cursor-pointer list-none items-center gap-1 rounded-md border bg-card px-2 py-1.5 text-xs font-medium uppercase hover:bg-muted [&::-webkit-details-marker]:hidden"
      >
        <Languages className="size-3.5 text-muted-foreground" aria-hidden="true" />
        {language}
        <ChevronDown className="size-3 text-muted-foreground" aria-hidden="true" />
      </summary>
      <ul aria-label={t("lang.label")} className="absolute right-0 z-30 mt-1 w-40 overflow-hidden rounded-md border bg-popover py-1 text-sm shadow-md">
        {LANGUAGES.map((l) => (
          <li key={l}>
            <button
              type="button"
              lang={l}
              aria-current={language === l ? "true" : undefined}
              onClick={() => {
                if (menu.current) menu.current.open = false;
                if (language !== l) void setLanguage(l);
              }}
              className={cn("flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-muted", language === l && "font-medium")}
            >
              <Check className={cn("size-3.5", language === l ? "text-amber-600" : "invisible")} aria-hidden="true" />
              {NATIVE_NAMES[l]}
              <span className="ml-auto text-xs uppercase text-muted-foreground">{l}</span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
