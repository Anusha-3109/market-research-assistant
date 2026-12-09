"use client";

import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { applyTheme, readTheme, subscribeTheme, THEMES, type Theme } from "@/frontend/lib/theme";
import type { MessageKey } from "@/backend/i18n/translate";
import { cn } from "@/frontend/lib/utils";

const ICONS: Record<Theme, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };

/** The theme menu at the top right: Light (Blush), Dark (Dusk) or the device's setting. Kept on this device. Built like the language menu. */
export function ThemeSwitch({ className }: { className?: string }) {
  const t = useT();
  const menu = useRef<HTMLDetailsElement>(null);
  // "system" on the server; the saved choice in the browser (the page itself is already in the right colours).
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "system" as const);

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

  const Current = ICONS[theme];
  const name = (th: Theme) => t(`theme.${th}` as MessageKey);
  return (
    <details ref={menu} className={cn("relative", className)}>
      <summary
        aria-label={`${t("theme.label")}: ${name(theme)}`}
        title={t("theme.label")}
        className="flex cursor-pointer list-none items-center rounded-md border bg-card p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground [&::-webkit-details-marker]:hidden"
      >
        <Current className="size-4" aria-hidden="true" />
      </summary>
      <ul aria-label={t("theme.label")} className="absolute right-0 z-30 mt-1 w-40 overflow-hidden rounded-md border bg-popover py-1 text-sm shadow-md">
        {THEMES.map((th) => {
          const Icon = ICONS[th];
          return (
            <li key={th}>
              <button
                type="button"
                aria-current={theme === th ? "true" : undefined}
                onClick={() => {
                  if (menu.current) menu.current.open = false;
                  applyTheme(th);
                }}
                className={cn("flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-muted", theme === th && "font-medium")}
              >
                <Check className={cn("size-3.5", theme === th ? "text-[var(--tile-accent)]" : "invisible")} aria-hidden="true" />
                <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />
                {name(th)}
              </button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
