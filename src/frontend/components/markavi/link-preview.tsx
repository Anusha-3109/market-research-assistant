"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/frontend/components/i18n-provider";
import { usePicturesAllowed } from "@/frontend/components/markavi/pictures-context";
import { localeOf } from "@/backend/i18n/languages";
import type { Source } from "@/backend/report/schema";

// A link to a source with a preview card. When the pointer rests on the link
// for half a second (or keyboard focus reaches it), a small card with the
// source's picture, title, site and the sentences quoted from it fades in
// below the link, rising into place; with no room below it opens above. It
// stays while the pointer is on the link or the card and fades a moment after
// it leaves. On touch screens there is no card: a tap opens the link as
// usual. Reduced motion shows and hides the card without the rise.

const OPEN_DELAY = 500;
const CLOSE_DELAY = 200;
const FADE_MS = 160;
const RISE = 6; // px
const GAP = 8; // px between the link and the card
const WIDTH = 300;

type Place = { top: number; left: number; above: boolean; still: boolean };

type Props = {
  source: Source;
  runId: string;
  /** The sentences quoted from the source, shown in the card. */
  quote?: string | null;
  className?: string;
  "aria-label"?: string;
  children: React.ReactNode;
};

export function LinkPreview({ source, runId, quote, className, children, ...rest }: Props) {
  const { t, language } = useI18n();
  const id = useId();
  const link = useRef<HTMLAnchorElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false); // the card is in the page
  const [shown, setShown] = useState(false); // and faded in
  const [place, setPlace] = useState<Place | null>(null);
  const pictures = usePicturesAllowed();
  const [picture, setPicture] = useState<"loading" | "ok" | "none">(pictures ? "loading" : "none");

  const clear = () => window.clearTimeout(timer.current);
  const show = useCallback(() => {
    clear();
    setOpen(true);
  }, []);
  const hide = useCallback(() => {
    clear();
    setShown(false);
    timer.current = window.setTimeout(() => setOpen(false), FADE_MS);
  }, []);
  const later = (fn: () => void, ms: number) => {
    clear();
    timer.current = window.setTimeout(fn, ms);
  };

  // Place the card once it is in the page and its height is known.
  useLayoutEffect(() => {
    if (!open || !link.current || !card.current) return;
    const r = link.current.getBoundingClientRect();
    const h = card.current.offsetHeight;
    const w = Math.min(WIDTH, window.innerWidth - 16);
    const above = window.innerHeight - r.bottom < h + GAP + 8 && r.top > h + GAP + 8;
    setPlace({
      top: above ? r.top - GAP - h : r.bottom + GAP,
      left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)),
      above,
      still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    });
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, [open]);

  // Scrolling or resizing moves the link away: close. Escape closes too.
  useEffect(() => {
    if (!open) return;
    const close = () => hide();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();
    window.addEventListener("scroll", close, { passive: true, capture: true });
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, hide]);

  useEffect(() => clear, []);

  const label =
    source.type === "sec_filing" || source.type === "earnings_release"
      ? t("report.officialFiling")
      : source.official
        ? t("report.ownWebsite")
        : null;
  const date = source.publishedAt ? new Date(source.publishedAt).toLocaleDateString(localeOf(language)) : null;
  const still = place?.still ?? false;
  const rise = still ? 0 : RISE; // starts a little lower and rises, above or below the link

  return (
    <>
      <a
        ref={link}
        href={source.url}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        aria-describedby={open ? id : undefined}
        onPointerEnter={(e) => e.pointerType !== "touch" && later(show, OPEN_DELAY)}
        onPointerLeave={(e) => e.pointerType !== "touch" && (open ? later(hide, CLOSE_DELAY) : clear())}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && show()}
        onBlur={hide}
        {...rest}
      >
        {children}
      </a>
      {open &&
        createPortal(
          <div
            ref={card}
            id={id}
            role="tooltip"
            onPointerEnter={clear}
            onPointerLeave={() => later(hide, CLOSE_DELAY)}
            className="surface-card fixed z-50 flex gap-3 p-3 text-left text-sm shadow-lg"
            style={{
              width: `min(${WIDTH}px, calc(100vw - 16px))`,
              top: place?.top ?? -9999,
              left: place?.left ?? 0,
              opacity: shown ? 1 : 0,
              transform: `translate3d(0, ${shown ? 0 : rise}px, 0)`,
              transition: `opacity ${FADE_MS}ms ease-out${still ? "" : `, transform ${FADE_MS + 60}ms cubic-bezier(0.2, 0.8, 0.2, 1)`}`,
            }}
          >
            <div className="relative size-16 shrink-0 overflow-hidden rounded-md bg-muted">
              {picture !== "ok" && (
                <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-lg font-semibold uppercase text-muted-foreground">
                  {source.site.replace(/^www\./, "").charAt(0)}
                </span>
              )}
              {picture !== "none" && (
                // eslint-disable-next-line @next/next/no-img-element -- a picture from our own route, sized by the card
                <img
                  src={`/api/runs/${encodeURIComponent(runId)}/sources/${encodeURIComponent(source.id)}/picture`}
                  alt=""
                  loading="lazy"
                  onLoad={(e) => setPicture(e.currentTarget.naturalWidth > 0 ? "ok" : "none")}
                  onError={() => setPicture("none")}
                  className={`absolute inset-0 size-full object-cover ${picture === "ok" ? "" : "invisible"}`}
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 font-medium leading-snug">{source.title}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {[source.site, date, label].filter(Boolean).join(" · ")}
              </p>
              {quote && <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-muted-foreground">“{quote}”</p>}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
