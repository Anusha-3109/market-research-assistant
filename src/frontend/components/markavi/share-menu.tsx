"use client";

import { Check, ChevronDown, Copy, Link2, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import { Button } from "@/frontend/components/ui/button";
import { api, ApiError } from "@/frontend/lib/client/api";
import { localeOf } from "@/backend/i18n/languages";
import type { MessageKey } from "@/backend/i18n/translate";
import type { ShareLink } from "@/backend/share/shares";

const DAYS = [1, 7, 30] as const;

/**
 * Share a saved report as a read-only link that expires. The link is shown
 * once, right after it is made; active links can be turned off at once.
 */
export function ShareMenu({ runId }: { runId: string }) {
  const { t, language } = useI18n();
  const menu = useRef<HTMLDetailsElement>(null);
  const [days, setDays] = useState<number>(7);
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Close on a click outside or Escape, like the other menus.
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

  const load = () =>
    api
      .shares(runId)
      .then(setLinks)
      .catch(() => setLinks([]));

  function toggled() {
    if (menu.current?.open) load();
    else {
      setMade(null); // the link is shown once: closing the menu forgets it
      setCopied(false);
      setError(null);
    }
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const { token } = await api.createShare(runId, days);
      setMade(`${window.location.origin}/share/${token}`);
      setCopied(false);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("share.failed"));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    try {
      await api.revokeShare(runId, id);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("share.failed"));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const until = (at: string) => new Date(at).toLocaleString(localeOf(language), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <details ref={menu} className="relative" onToggle={toggled}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md border bg-card px-3 py-1.5 text-sm hover:bg-muted [&::-webkit-details-marker]:hidden">
        <Link2 className="size-3.5" aria-hidden="true" /> {t("share.button")} <ChevronDown className="size-3.5" aria-hidden="true" />
      </summary>
      <div className="absolute right-0 z-20 mt-1 w-80 space-y-3 rounded-md border bg-popover p-3 text-sm shadow-md">
        <p className="text-xs text-muted-foreground">{t("share.intro")}</p>
        <fieldset className="flex items-center gap-2">
          <legend className="sr-only">{t("share.duration")}</legend>
          {DAYS.map((d) => (
            <label key={d} className={`cursor-pointer rounded-md border px-2 py-1 text-xs ${days === d ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted"}`}>
              <input type="radio" name={`share-days-${runId}`} value={d} checked={days === d} onChange={() => setDays(d)} className="sr-only" />
              {t(`share.days.${d}` as MessageKey)}
            </label>
          ))}
          <Button size="sm" className="ml-auto" onClick={create} disabled={busy}>
            {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
            {t("share.create")}
          </Button>
        </fieldset>

        {made && (
          <div className="space-y-1.5 rounded-md border border-primary/30 bg-primary/5 p-2">
            <div className="flex gap-1.5">
              <input readOnly value={made} aria-label={t("share.linkLabel")} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded border bg-background px-2 py-1 font-mono text-xs" />
              <Button size="sm" variant="outline" onClick={copy} aria-label={t("share.copy")}>
                {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
              </Button>
            </div>
            <p role="status" className="text-xs text-muted-foreground">
              {copied ? t("share.copied") : t("share.onlyOnce")}
            </p>
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}

        <div>
          <p className="mb-1 text-xs font-medium">{t("share.active")}</p>
          {links === null ? (
            <p className="text-xs text-muted-foreground">{t("common.loading")}</p>
          ) : links.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("share.none")}</p>
          ) : (
            <ul className="space-y-1">
              {links.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2 text-xs">
                  <span>{t("share.until", { date: until(l.expiresAt) })}</span>
                  <button type="button" onClick={() => revoke(l.id)} disabled={busy} className="rounded px-1.5 py-0.5 text-destructive hover:bg-destructive/10">
                    {t("share.turnOff")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </details>
  );
}
