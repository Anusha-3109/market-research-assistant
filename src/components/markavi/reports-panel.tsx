"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { useT } from "@/components/i18n-provider";
import { RunsList } from "@/components/markavi/runs-list";

/** Your reports: always shown on wide screens; behind a button on a phone, so the page itself comes first. */
export function ReportsPanel({ currentId }: { currentId?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="mb-2 flex w-full items-center justify-between text-xs font-medium uppercase tracking-wide text-muted-foreground md:pointer-events-none"
      >
        {t("runs.yours")}
        <ChevronDown className={`size-4 transition-transform md:hidden ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      <div className={open ? "block" : "hidden md:block"}>
        <RunsList currentId={currentId} />
      </div>
    </div>
  );
}
