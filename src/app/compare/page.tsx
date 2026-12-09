import { Suspense } from "react";
import { ComparePageClient } from "@/frontend/components/markavi/compare-page-client";

/** Two saved reports side by side; their IDs are read from the address in the browser, inside Suspense (a Next.js 16 rule). */
export default function ComparePage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading…</p>}>
      <ComparePageClient />
    </Suspense>
  );
}
