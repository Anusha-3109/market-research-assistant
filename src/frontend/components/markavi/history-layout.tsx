"use client";

import { useState, type ReactNode } from "react";
import { PanelLeft } from "lucide-react";
import { useT } from "@/frontend/components/i18n-provider";

/** A History card with a toggle above the page. Open, the reports list sits on the left and the page on the right. */
export function HistoryLayout({ panel, children }: { panel: ReactNode; children: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);

  return (
    <div className="mx-auto flex w-full max-w-6xl items-start gap-3 px-4 py-6">
      {/* The toggle sits on the same line as the page's first heading, before it. */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={t("search.reports")}
        className={`mt-1 inline-flex shrink-0 rounded-md p-1 hover:opacity-70 ${open ? "text-foreground" : "text-muted-foreground"}`}
      >
        <PanelLeft className="size-5" aria-hidden="true" />
      </button>

      <div className="flex min-w-0 flex-1 items-start gap-6">
        {open && <aside className="w-60 shrink-0">{panel}</aside>}
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
