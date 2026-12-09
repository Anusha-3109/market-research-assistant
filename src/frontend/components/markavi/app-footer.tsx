"use client";

import { Compass } from "lucide-react";
import Link from "next/link";
import { useT } from "@/frontend/components/i18n-provider";

const REPO = "https://github.com/Anusha-3109/market-research-assistant";

/** The footer at the end of every app page: the tagline, and the links to GitHub, Architecture, Settings, Help and Privacy. */
export function AppFooter() {
  const t = useT();
  return (
    <footer className="border-t bg-card/60">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <Compass className="size-5" aria-hidden="true" />
          <span>{t("home.footer.tagline")}</span>
        </div>
        <nav aria-label={t("nav.main")} className="flex flex-wrap gap-5">
          <a href={`${REPO}/tree/nextjs-rebuild`} target="_blank" rel="noreferrer" className="hover:text-foreground">
            {t("nav.github")}
          </a>
          <a href={`${REPO}/blob/nextjs-rebuild/docs/architecture.md`} target="_blank" rel="noreferrer" className="hover:text-foreground">
            {t("home.footer.architecture")}
          </a>
          <Link href="/settings" className="hover:text-foreground">
            {t("nav.settings")}
          </Link>
          <Link href="/help" className="hover:text-foreground">
            {t("nav.help")}
          </Link>
        </nav>
      </div>
    </footer>
  );
}
