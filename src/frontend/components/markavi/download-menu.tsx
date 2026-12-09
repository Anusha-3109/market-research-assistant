"use client";

import { ChevronDown, Download, FileText, FileType, Presentation } from "lucide-react";
import { useEffect, useRef } from "react";
import { useT } from "@/frontend/components/i18n-provider";

const FORMATS = [
  { format: "md", label: "download.markdown", ext: ".md", icon: FileText },
  { format: "pdf", label: "download.pdf", ext: ".pdf", icon: FileType },
  { format: "pptx", label: "download.slides", ext: ".pptx", icon: Presentation },
] as const;

/** Download a saved report as Markdown, PDF or slides. The server makes the file; nothing is sent to a model. */
export function DownloadMenu({ runId }: { runId: string }) {
  const t = useT();
  const menu = useRef<HTMLDetailsElement>(null);

  // Close on a click outside or Escape, like other menus.
  useEffect(() => {
    const close = (e: Event) => {
      const el = menu.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  return (
    <details ref={menu} className="relative">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md border bg-card px-3 py-1.5 text-sm hover:bg-muted [&::-webkit-details-marker]:hidden">
        <Download className="size-3.5" aria-hidden="true" /> {t("download.button")} <ChevronDown className="size-3.5" aria-hidden="true" />
      </summary>
      <ul className="absolute right-0 z-20 mt-1 w-48 overflow-hidden rounded-md border bg-popover text-sm shadow-md">
        {FORMATS.map(({ format, label, ext, icon: Icon }) => (
          <li key={format} className="border-t first:border-t-0">
            <a
              href={`/api/runs/${encodeURIComponent(runId)}/export?format=${format}`}
              download
              onClick={() => menu.current && (menu.current.open = false)}
              className="flex items-center gap-2 px-3 py-2 hover:bg-muted"
            >
              <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
              {t(label)} <span className="text-xs text-muted-foreground">{ext}</span>
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
