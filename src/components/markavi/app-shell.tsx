import Link from "next/link";
import { Compass, UserRound } from "lucide-react";
import { ReportsPanel } from "@/components/markavi/reports-panel";

/** The page frame: the name, your reports on the left (behind a button on a phone), the page on the right. */
export function AppShell({ children, currentId }: { children: React.ReactNode; currentId?: string }) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-6 md:flex-row md:gap-6">
      <aside className="md:w-60 md:shrink-0">
        <div className="mb-3 flex items-center justify-between gap-3 md:block">
          <Link href="/" className="flex items-center gap-2 font-semibold md:mb-4">
            <Compass className="size-5" aria-hidden="true" /> Markavi
          </Link>
          <div className="flex items-center gap-2 md:block">
            <Link href="/" className="rounded-md border bg-card px-3 py-1.5 text-sm hover:bg-muted md:mb-4 md:block md:py-2">
              + New research
            </Link>
            <Link href="/account" aria-label="Account" className="rounded-md border bg-card p-1.5 text-muted-foreground hover:bg-muted md:hidden">
              <UserRound className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
        <ReportsPanel currentId={currentId} />
        <Link href="/account" className="mt-3 hidden items-center gap-2 text-sm text-muted-foreground hover:text-foreground md:flex">
          <UserRound className="size-4" aria-hidden="true" /> Account
        </Link>
      </aside>
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
