"use client";

import { Compass, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LanguageSwitch } from "@/frontend/components/markavi/language-switch";
import { ThemeSwitch } from "@/frontend/components/markavi/theme-switch";
import { useT } from "@/frontend/components/i18n-provider";

const GITHUB_URL = "https://github.com/Anusha-3109/market-research-assistant";
const LINKS = [
  { href: "/#how", label: "nav.howItWorks", active: () => false },
  { href: "/#safety", label: "nav.safety", active: () => false },
  { href: "/flow", label: "nav.flow", active: (p: string) => p.startsWith("/flow") },
  { href: "/benchmarks", label: "nav.benchmarks", active: (p: string) => p.startsWith("/benchmarks") || p.startsWith("/evaluation") },
] as const;

/** The bar across the top of every page: the name on the left; How it works, Safety, Flow, Benchmarks, GitHub, language, theme and the account on the right. */
export function TopBar() {
  const t = useT();
  const pathname = usePathname() ?? "/";
  return (
    <header className="border-b bg-card/80 backdrop-blur">
      <nav aria-label={t("nav.main")} className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 text-sm sm:px-4">
        <Link href="/" className="mr-auto flex items-center gap-2 font-semibold">
          <Compass className="size-5" aria-hidden="true" />
          Markavi
        </Link>
        {LINKS.map(({ href, label, active }) => {
          const current = active(pathname);
          return (
            <Link
              key={href}
              href={href}
              aria-current={current ? "page" : undefined}
              className={`rounded-md px-1.5 py-1.5 ${current ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {t(label)}
            </Link>
          );
        })}
        <a href={GITHUB_URL} className="rounded-full bg-foreground px-4 py-1.5 font-medium text-background hover:opacity-90">
          {t("nav.github")}
        </a>
        <LanguageSwitch />
        <ThemeSwitch />
        <Link
          href="/account"
          aria-label={t("nav.account")}
          aria-current={pathname.startsWith("/account") ? "page" : undefined}
          className={`shrink-0 rounded-md border p-1.5 hover:bg-muted ${pathname.startsWith("/account") ? "bg-muted text-foreground" : "bg-card text-muted-foreground"}`}
        >
          <UserRound className="size-4" aria-hidden="true" />
        </Link>
      </nav>
    </header>
  );
}
