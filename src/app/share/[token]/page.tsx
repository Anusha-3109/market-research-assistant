import type { Metadata } from "next";
import { Suspense } from "react";
import { SharePageClient } from "@/frontend/components/markavi/share-view";

/** A shared report: kept out of search engines, and the address (with its token) is not sent to other sites. */
export const metadata: Metadata = {
  title: "Shared report · Markavi",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** Opens without signing in (see proxy.ts); the token is read in the browser, inside Suspense (a Next.js 16 rule). */
export default function SharePage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading…</p>}>
      <SharePageClient />
    </Suspense>
  );
}
