"use client";

import { useEffect, useRef, useState } from "react";
import { PULL_HOLD, pullOffset, pullProgress, releaseAction } from "@/frontend/lib/client/pull";

// Pull to refresh for a list on touch screens. When the page is at its top and
// the finger drags down on the list, the list follows with growing resistance,
// and a ring spinner above it fades in and turns. Let go past the line and the
// list stays down while the ring spins and onRefresh runs, then slides back
// up; a shorter pull springs back. With reduced motion it snaps back without
// sliding and the ring does not spin. The refresh button beside the list's
// heading does the same for people who cannot drag.

const SLIDE = "transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1)";
const RING = 2 * Math.PI * 9; // the ring's circumference (r = 9)

type Props = {
  onRefresh: () => Promise<void>;
  refreshing: boolean;
  children: React.ReactNode;
};

export function PullToRefresh({ onRefresh, refreshing, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [still, setStill] = useState(false);
  const refreshRef = useRef(onRefresh);
  const busyRef = useRef(refreshing);

  useEffect(() => {
    refreshRef.current = onRefresh;
    busyRef.current = refreshing;
  }, [onRefresh, refreshing]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setStill(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let startY: number | null = null;
    let current = 0;

    const onStart = (e: TouchEvent) => {
      // Only from the very top of the page, one finger, and not while loading.
      if (busyRef.current || e.touches.length !== 1 || window.scrollY > 0) return;
      startY = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      const drag = e.touches[0].clientY - startY;
      if (drag <= 0 || window.scrollY > 0) {
        // Scrolling up, or the page moved: this is not a pull.
        if (current > 0) {
          current = 0;
          setOffset(0);
          setDragging(false);
        }
        if (window.scrollY > 0) startY = null;
        return;
      }
      // Ours now: stop the page from scrolling and the browser's own pull to refresh.
      if (e.cancelable) e.preventDefault();
      current = pullOffset(drag);
      setDragging(true);
      setOffset(current);
    };
    const onEnd = () => {
      if (startY === null) return;
      startY = null;
      setDragging(false);
      if (releaseAction(current) === "refresh") {
        setOffset(PULL_HOLD);
        void refreshRef.current().finally(() => {
          current = 0;
          setOffset(0);
        });
      } else {
        current = 0;
        setOffset(0);
      }
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd, { passive: true });
    el.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  // The ring belongs to a pull; a refresh from the button turns the button's own icon.
  const progress = refreshing ? 1 : pullProgress(offset);
  const transition = dragging || still ? "none" : SLIDE;

  return (
    <div ref={ref} className="relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 flex justify-center"
        style={{
          opacity: offset > 0 ? progress : 0,
          transform: `translate3d(0, ${offset / 2 - 12}px, 0)`,
          transition: dragging || still ? "none" : `${SLIDE}, opacity 200ms`,
        }}
      >
        <svg
          viewBox="0 0 24 24"
          className={`size-6 text-[var(--tile-accent)] ${refreshing && !still ? "animate-spin" : ""}`}
          style={refreshing ? undefined : { transform: `rotate(${progress * 270}deg)` }}
        >
          <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
          <circle
            cx="12"
            cy="12"
            r="9"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={`${RING * (refreshing ? 0.7 : progress * 0.85)} ${RING}`}
            transform="rotate(-90 12 12)"
          />
        </svg>
      </div>
      <div style={{ transform: offset > 0 ? `translate3d(0, ${offset}px, 0)` : undefined, transition }}>{children}</div>
    </div>
  );
}
