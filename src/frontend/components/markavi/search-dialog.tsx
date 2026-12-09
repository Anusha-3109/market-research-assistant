"use client";

import { Building2, FileText, Search, Swords } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import { api } from "@/frontend/lib/client/api";
import { localeOf } from "@/backend/i18n/languages";
import type { MessageKey } from "@/backend/i18n/translate";
import { nameKey } from "@/backend/report/changes";
import { matchItems, type SearchItem, type SearchKind } from "@/backend/search/match";

/**
 * Search across your saved reports: Ctrl+K (⌘K on a Mac) anywhere, or the
 * Search button in the top bar. The names are loaded when it opens; what you
 * type is matched here in the browser and never sent anywhere.
 */

const KINDS: { kind: SearchKind; title: MessageKey; icon: typeof Search }[] = [
  { kind: "competitor", title: "search.competitors", icon: Swords },
  { kind: "company", title: "search.companies", icon: Building2 },
  { kind: "report", title: "search.reports", icon: FileText },
];

export function SearchButton() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [mac, setMac] = useState(false);

  useEffect(() => {
    // Shown after the first paint, so the server's text and the browser's agree.
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
    const id = requestAnimationFrame(() => setMac(isMac));
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("search.open")}
        aria-keyshortcuts="Control+K Meta+K"
        className="flex shrink-0 items-center gap-1.5 rounded-md border bg-card px-2 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground sm:ml-1"
      >
        <Search className="size-4" aria-hidden="true" />
        <span className="hidden md:inline">{t("search.button")}</span>
        <kbd className="hidden rounded border bg-muted px-1 font-sans text-[10px] lg:inline">{mac ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      {open && <SearchDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const { t, language } = useI18n();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const listId = useId();
  const [items, setItems] = useState<SearchItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    // Not closed again in the cleanup: closing fires the dialog's close event, which would end the search
    // (React runs this twice in development); the element simply goes away when the search ends.
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    let alive = true;
    api
      .searchIndex()
      .then((list) => alive && setItems(list))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  const results = useMemo(() => (items ? matchItems(items, query) : []), [items, query]);
  // Grouped as shown, so the arrow keys move in the order the eye reads.
  const grouped = useMemo(() => KINDS.map((k) => ({ ...k, list: results.filter((r) => r.kind === k.kind) })).filter((g) => g.list.length > 0), [results]);
  const ordered = useMemo(() => grouped.flatMap((g) => g.list), [grouped]);
  const current = Math.min(active, Math.max(ordered.length - 1, 0));

  const go = useCallback(
    (item: SearchItem) => {
      const find = item.kind === "report" || item.role === "self" ? "" : `?find=${encodeURIComponent(nameKey(item.name))}`;
      onClose();
      router.push(`/runs/${encodeURIComponent(item.runId)}${find}`);
    },
    [onClose, router],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!ordered.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((current + step + ordered.length) % ordered.length);
    } else if (e.key === "Enter" && ordered[current]) {
      e.preventDefault();
      go(ordered[current]);
    }
  };

  useEffect(() => {
    document.getElementById(`${listId}-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [current, listId]);

  const date = (at: string) => new Date(at).toLocaleDateString(localeOf(language), { day: "numeric", month: "short" });
  const roleName = (item: SearchItem) => (item.role && item.role !== "self" ? t(`chart.rel.${item.role}` as MessageKey) : null);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
      aria-label={t("search.title")}
      className="m-auto mt-[12vh] w-[min(36rem,calc(100vw-2rem))] rounded-xl border bg-popover p-0 text-popover-foreground shadow-xl backdrop:bg-black/40"
    >
      <div className="flex items-center gap-2 border-b px-3">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded={ordered.length > 0}
          aria-controls={listId}
          aria-activedescendant={ordered.length ? `${listId}-${current}` : undefined}
          aria-autocomplete="list"
          aria-label={t("search.title")}
          placeholder={t("search.placeholder")}
          className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        <kbd className="rounded border bg-muted px-1.5 text-[10px] text-muted-foreground">Esc</kbd>
      </div>
      <div className="max-h-[50vh] overflow-y-auto p-1.5">
        {failed ? (
          <p role="alert" className="p-3 text-sm text-destructive">
            {t("search.failed")}
          </p>
        ) : !items ? (
          <p className="p-3 text-sm text-muted-foreground">{t("common.loading")}</p>
        ) : !query.trim() ? (
          <p className="p-3 text-sm text-muted-foreground">{items.length ? t("search.hint") : t("search.empty")}</p>
        ) : !ordered.length ? (
          <p role="status" className="p-3 text-sm text-muted-foreground">
            {t("search.none", { query: query.trim() })}
          </p>
        ) : (
          <ul id={listId} role="listbox" aria-label={t("search.title")}>
            {grouped.map((g) => (
              <li key={g.kind} role="presentation">
                <p className="px-2 pt-2 pb-1 text-[11px] font-medium text-muted-foreground uppercase">{t(g.title)}</p>
                <ul role="presentation">
                  {g.list.map((item) => {
                    const i = ordered.indexOf(item);
                    const Icon = g.icon;
                    const role = roleName(item);
                    return (
                      <li
                        key={`${item.runId}-${item.kind}-${item.name}`}
                        id={`${listId}-${i}`}
                        role="option"
                        aria-selected={i === current}
                        onMouseMove={() => setActive(i)}
                        onClick={() => go(item)}
                        className={`flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm ${i === current ? "bg-muted" : ""}`}
                      >
                        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">
                          <span className="font-medium">{item.name}</span>
                          {role && <span className="text-muted-foreground"> · {role}</span>}
                        </span>
                        {item.kind !== "report" && <span className="max-w-[45%] truncate text-xs text-muted-foreground">{item.reportTitle}</span>}
                        <span className="shrink-0 text-xs text-muted-foreground">{date(item.savedAt)}</span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="border-t px-3 py-2 text-[11px] text-muted-foreground">{t("search.footer")}</p>
    </dialog>
  );
}

/** Classes that light up the thing a search result jumped to, for a moment. */
const FLASH = ["ring-2", "ring-amber-400", "ring-offset-2", "ring-offset-background", "rounded-md"];

/**
 * On a report opened from Search with ?find=<name>, scrolls to that competitor
 * or company once the report is shown and lights it up for a moment. The
 * address loses ?find afterwards, so a reload does not jump again.
 */
export function useFindOnPage(ready: boolean) {
  const find = useSearchParams().get("find");
  useEffect(() => {
    if (!ready || !find || !/^[a-z0-9]{1,200}$/.test(find)) return;
    let tries = 0;
    let undo: ReturnType<typeof setTimeout> | undefined;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const timer = setInterval(() => {
      const target = document.querySelector<HTMLElement>(`[data-find="${find}"]`);
      if (!target && ++tries < 20) return;
      clearInterval(timer);
      const url = new URL(window.location.href);
      url.searchParams.delete("find");
      window.history.replaceState(window.history.state, "", url);
      if (!target) return;
      // Sections fade in as they come into view and change the page's height, so it scrolls again once they have settled.
      target.scrollIntoView({ block: "center" });
      target.classList.add(...FLASH);
      settle = setTimeout(() => target.scrollIntoView({ block: "center" }), 700);
      undo = setTimeout(() => target.classList.remove(...FLASH), 3000);
    }, 200);
    return () => {
      clearInterval(timer);
      if (undo) clearTimeout(undo);
      if (settle) clearTimeout(settle);
    };
  }, [ready, find]);
}
