import { AppFooter } from "@/frontend/components/markavi/app-footer";
import { HistoryLayout } from "@/frontend/components/markavi/history-layout";
import { ReportsPanel } from "@/frontend/components/markavi/reports-panel";
import { ScrollReveal } from "@/frontend/components/markavi/scroll-reveal";
import { TopBar } from "@/frontend/components/markavi/top-bar";

/**
 * The page frame: the top bar, then the page, then the footer at the end of the
 * page (kept at the bottom even when the page is short). "panel" (the default)
 * shows your reports on the left (behind a button on a phone); "toggle" puts a
 * History button above the page, which opens your reports on the left. Its
 * cards are revealed on scroll.
 */
export function AppShell({ children, currentId, layout = "panel" }: { children: React.ReactNode; currentId?: string; layout?: "panel" | "toggle" | "plain" }) {
  if (layout === "plain") {
    // No reports list and no toggle: the page is centred in the content width.
    return (
      <div className="flex min-h-dvh flex-col">
        <TopBar />
        <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
          <ScrollReveal items="section, .surface-card">{children}</ScrollReveal>
        </div>
        <AppFooter />
      </div>
    );
  }
  if (layout === "toggle") {
    return (
      <div className="flex min-h-dvh flex-col">
        <TopBar />
        <div className="flex-1">
          <HistoryLayout panel={<ReportsPanel currentId={currentId} />}>
            <ScrollReveal items="section, .surface-card">{children}</ScrollReveal>
          </HistoryLayout>
        </div>
        <AppFooter />
      </div>
    );
  }
  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar />
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-6 md:flex-row md:gap-6">
        <aside className="md:w-60 md:shrink-0">
          <ReportsPanel currentId={currentId} />
        </aside>
        <main className="min-w-0 flex-1">
          {/* Every page's cards and sections fade, grow and rise in as they scroll into view. */}
          <ScrollReveal items="section, .surface-card">{children}</ScrollReveal>
        </main>
      </div>
      <AppFooter />
    </div>
  );
}
