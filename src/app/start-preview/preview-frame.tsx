import Link from "next/link";
import { Compass, Settings, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { LanguageSwitch } from "@/components/markavi/language-switch";
import { ReportsPanel } from "@/components/markavi/reports-panel";
import { ThemeSwitch } from "@/components/markavi/theme-switch";
import { requestLanguage } from "@/lib/i18n/server";
import { translator } from "@/lib/i18n/translate";
import { HistoryLayout } from "@/components/markavi/history-layout";

/** Local preview only: the frame shared by the preview pages. Top bar: logo on the left; sections, GitHub, language, theme and account on the right. History sits just under the bar. Settings and Help are at the end of the start page. */
const SECTIONS = [
  { label: "How it works", href: "/start-preview#how", external: false },
  { label: "Flow", href: "/start-preview/flow", external: false },
  { label: "Benchmarks", href: "/start-preview/benchmarks", external: false },
  { label: "GitHub", href: "https://github.com/Anusha-3109/market-research-assistant", external: true },
];

export async function PreviewFrame({ children }: { children: ReactNode }) {
  const tr = translator(await requestLanguage());

  return (
    <>
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b px-4 py-3 text-sm">
        <Link href="/start-preview" className="flex items-center gap-2 font-semibold">
          <Compass className="size-5" aria-hidden="true" />
          Markavi
        </Link>
        <nav aria-label="Preview sections" className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-2">
          {SECTIONS.map((s) =>
            s.external ? (
              <a key={s.label} href={s.href} className="rounded-full bg-foreground px-4 py-1.5 font-medium text-background hover:opacity-90">
                {s.label}
              </a>
            ) : (
              <Link key={s.label} href={s.href} className="font-medium text-muted-foreground hover:text-foreground">
                {s.label}
              </Link>
            ),
          )}
        </nav>
        <div className="flex items-center gap-2">
          <LanguageSwitch />
          <ThemeSwitch />
          <Link href="/settings" aria-label={tr("nav.settings")} className="shrink-0 rounded-md border bg-card p-1.5 text-muted-foreground hover:bg-muted">
            <Settings className="size-4" aria-hidden="true" />
          </Link>
          <Link href="/account" aria-label={tr("nav.account")} className="shrink-0 rounded-md border bg-card p-1.5 text-muted-foreground hover:bg-muted">
            <UserRound className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </header>

      <HistoryLayout panel={<ReportsPanel />}>{children}</HistoryLayout>
    </>
  );
}
