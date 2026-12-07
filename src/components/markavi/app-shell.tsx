import { ReportsPanel } from "@/components/markavi/reports-panel";
import { ScrollReveal } from "@/components/markavi/scroll-reveal";
import { TopBar } from "@/components/markavi/top-bar";

/**
 * The page frame: the top bar (Research, Evaluation, new research, account),
 * your reports on the left (behind a button on a phone), the page on the right,
 * its cards revealed on scroll.
 */
export function AppShell({ children, currentId }: { children: React.ReactNode; currentId?: string }) {
  return (
    <>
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
    </>
  );
}
