import { Suspense } from "react";
import { RunPageClient } from "@/frontend/components/markavi/run-page-client";

/** The run's ID is read from the address in the browser, inside Suspense (a Next.js 16 rule). */
export default function RunPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading…</p>}>
      <RunPageClient />
    </Suspense>
  );
}
