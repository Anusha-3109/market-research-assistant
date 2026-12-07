"use client";

import { BarChart3, CircleHelp, Compass, Settings, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LanguageSwitch } from "@/components/markavi/language-switch";
import { SearchButton } from "@/components/markavi/search-dialog";
import { ThemeSwitch } from "@/components/markavi/theme-switch";
import { useT } from "@/components/i18n-provider";
import type { MessageKey } from "@/lib/i18n/translate";

const LINKS: { href: string; label: MessageKey; icon?: typeof BarChart3; active: (p: string) => boolean }[] = [
  { href: "/", label: "nav.research", active: (p) => p === "/" || p.startsWith("/runs/") },
  { href: "/evaluation", label: "nav.evaluation", icon: BarChart3, active: (p) => p.startsWith("/evaluation") },
  { href: "/settings", label: "nav.settings", icon: Settings, active: (p) => p.startsWith("/settings") },
  { href: "/help", label: "nav.help", icon: CircleHelp, active: (p) => p.startsWith("/help") },
];

/** The bar across the top of every page: the name, Research, Evaluation, Settings and Help, a new research run, Search (Ctrl+K), the language, the theme and the account. */
export function TopBar() {
  const t = useT();
  const pathname = usePathname() ?? "/";
  return (
    <header className="border-b bg-card/80 backdrop-blur">
      <nav aria-label={t("nav.main")} className="mx-auto flex w-full max-w-6xl items-center gap-0.5 px-3 py-2.5 text-sm sm:gap-1 sm:px-4">
        <Link href="/" className="mr-1 flex items-center gap-2 font-semibold sm:mr-4">
          <Compass className="size-5" aria-hidden="true" />
          <span className="hidden sm:inline">Markavi</span>
        </Link>
        {LINKS.map(({ href, label, icon: Icon, active }) => {
          const current = active(pathname);
          return (
            <Link
              key={href}
              href={href}
              aria-current={current ? "page" : undefined}
              className={`flex items-center gap-1.5 rounded-md px-1.5 py-1.5 sm:px-2.5 ${current ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {Icon && <Icon className="size-4" aria-hidden="true" />}
              <span className={Icon ? "hidden md:inline" : undefined}>{t(label)}</span>
            </Link>
          );
        })}
        <span className="flex-1" />
        <Link href="/" className="hidden rounded-md border bg-card px-3 py-1.5 hover:bg-muted lg:block">
          {t("nav.newResearch")}
        </Link>
        <SearchButton />
        <LanguageSwitch className="sm:ml-1" />
        <ThemeSwitch className="sm:ml-1" />
        <Link
          href="/account"
          aria-label={t("nav.account")}
          aria-current={pathname.startsWith("/account") ? "page" : undefined}
          className={`shrink-0 rounded-md border p-1.5 hover:bg-muted sm:ml-1 ${pathname.startsWith("/account") ? "bg-muted text-foreground" : "bg-card text-muted-foreground"}`}
        >
          <UserRound className="size-4" aria-hidden="true" />
        </Link>
      </nav>
    </header>
  );
}
