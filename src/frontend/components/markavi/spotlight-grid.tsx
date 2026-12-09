"use client";

import { useEffect, useRef } from "react";

/**
 * A soft light that follows the pointer across cards. Each card has its own
 * light, clipped to the card, plus an edge light seen only through a thin ring
 * at the card's border, so the edges nearest the pointer light up and the far
 * ones stay dim. The lights move by transform only and fade by opacity only:
 * nothing is repainted while they move.
 *
 * Cards are either `SpotlightCard`s, or (with `cards`) any element matching a
 * selector, such as ".stat-tile, .surface-card": those get their lights added
 * when they appear, also later (a tab switch, data that loads).
 */

/** Medium glow: the light's diameter in pixels. */
const SIZE = 240;
/** Short lag: the share of the remaining distance covered each frame. */
const EASE = 0.28;
/** The card's own accent colour (coral in light, amber in dark). */
const DEFAULT_COLOR = "var(--tile-accent)";

const FADE = "pointer-events-none absolute opacity-0 transition-opacity duration-300 group-data-[spot-on]/spot:opacity-100";
const FILL_WRAP = `${FADE} left-0 top-0 -z-10`;
const EDGE_WRAP = `${FADE} inset-0 rounded-[inherit]`;
const LIGHT = "absolute left-0 top-0 block";

const lightBackground = (strength: number, color: string) =>
  `radial-gradient(circle closest-side, color-mix(in srgb, ${color} ${strength}%, transparent), transparent)`;
const EDGE_MASK = {
  mask: "linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)",
  WebkitMask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
  WebkitMaskComposite: "xor",
} as const;

/** Adds the two lights to a card that has none yet (the cards found by selector). */
function addLights(card: HTMLElement, color: string) {
  card.setAttribute("data-spot-card", "");
  if (getComputedStyle(card).position === "static") card.style.position = "relative";
  card.style.isolation = "isolate";
  card.style.overflow = "hidden";
  const make = (wrapClass: string, strength: number, edge: boolean) => {
    const wrap = document.createElement("span");
    wrap.setAttribute("aria-hidden", "true");
    wrap.className = wrapClass;
    if (edge) {
      wrap.style.padding = "1.5px";
      wrap.style.setProperty("mask", EDGE_MASK.mask);
      wrap.style.setProperty("-webkit-mask", EDGE_MASK.WebkitMask);
      wrap.style.setProperty("-webkit-mask-composite", EDGE_MASK.WebkitMaskComposite);
    }
    const light = document.createElement("span");
    light.setAttribute("data-spot-light", "");
    light.className = LIGHT;
    light.style.width = light.style.height = `${SIZE}px`;
    light.style.background = lightBackground(strength, color);
    light.style.willChange = "transform";
    wrap.appendChild(light);
    card.appendChild(wrap);
  };
  make(FILL_WRAP, 22, false);
  make(EDGE_WRAP, 95, true);
}

export function SpotlightGrid({ className, cards, children, ...rest }: { className?: string; cards?: string; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const grid = ref.current;
    if (!grid) return;

    // Cards found by selector get their lights now and whenever new ones appear.
    let observer: MutationObserver | null = null;
    if (cards) {
      const scan = () => {
        for (const el of grid.querySelectorAll<HTMLElement>(cards)) if (!el.hasAttribute("data-spot-card")) addLights(el, DEFAULT_COLOR);
      };
      scan();
      observer = new MutationObserver(scan);
      observer.observe(grid, { childList: true, subtree: true });
    }

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let target: { x: number; y: number } | null = null;
    let current: { x: number; y: number } | null = null;
    let frame = 0;

    const place = () => {
      if (!current) return;
      for (const card of grid.querySelectorAll<HTMLElement>("[data-spot-card]")) {
        const r = card.getBoundingClientRect();
        // Only cards the light can reach; the others keep their last place, unseen.
        if (current.x < r.left - SIZE || current.x > r.right + SIZE || current.y < r.top - SIZE || current.y > r.bottom + SIZE) continue;
        const t = `translate3d(${current.x - r.left - SIZE / 2}px, ${current.y - r.top - SIZE / 2}px, 0)`;
        for (const light of card.querySelectorAll<HTMLElement>(":scope > span > [data-spot-light]")) light.style.transform = t;
      }
    };
    const tick = () => {
      frame = 0;
      if (!target) return;
      if (!current || reduced.matches) current = { ...target };
      else current = { x: current.x + (target.x - current.x) * EASE, y: current.y + (target.y - current.y) * EASE };
      place();
      if (Math.abs(target.x - current.x) > 0.5 || Math.abs(target.y - current.y) > 0.5) frame = requestAnimationFrame(tick);
    };
    const moveTo = (x: number, y: number) => {
      target = { x, y };
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const show = (on: boolean) => grid.toggleAttribute("data-spot-on", on);

    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === "touch") return; // touch is handled below, so scrolling still works
      if (!grid.hasAttribute("data-spot-on")) current = null; // start where the pointer enters, no glide in from the last spot
      show(true);
      moveTo(e.clientX, e.clientY);
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType !== "touch") show(false);
    };
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      if (e.type === "touchstart") current = null;
      show(true);
      moveTo(t.clientX, t.clientY);
    };
    const onTouchEnd = () => show(false);
    // While the page scrolls under a still pointer, the lights follow the cards' new places.
    const onScroll = () => {
      if (grid.hasAttribute("data-spot-on") && target && !frame) frame = requestAnimationFrame(tick);
      if (current) place();
    };

    grid.addEventListener("pointermove", onPointer);
    grid.addEventListener("pointerenter", onPointer);
    grid.addEventListener("pointerleave", onLeave);
    grid.addEventListener("touchstart", onTouch, { passive: true });
    grid.addEventListener("touchmove", onTouch, { passive: true });
    grid.addEventListener("touchend", onTouchEnd);
    grid.addEventListener("touchcancel", onTouchEnd);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      grid.removeEventListener("pointermove", onPointer);
      grid.removeEventListener("pointerenter", onPointer);
      grid.removeEventListener("pointerleave", onLeave);
      grid.removeEventListener("touchstart", onTouch);
      grid.removeEventListener("touchmove", onTouch);
      grid.removeEventListener("touchend", onTouchEnd);
      grid.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("scroll", onScroll);
    };
  }, [cards]);

  return (
    <div ref={ref} className={`group/spot ${className ?? ""}`} {...rest}>
      {children}
    </div>
  );
}

const lightStyle = (strength: number, color: string): React.CSSProperties => ({ width: SIZE, height: SIZE, background: lightBackground(strength, color), willChange: "transform" });

/**
 * One card in a SpotlightGrid: its content plus its own clipped light and edge
 * light. `color` is any CSS colour (the card's accent colour when left out).
 */
export function SpotlightCard({ className, color = DEFAULT_COLOR, children }: { className?: string; color?: string; children: React.ReactNode }) {
  return (
    <div data-spot-card className={`relative isolate overflow-hidden ${className ?? ""}`}>
      <span aria-hidden="true" className={FILL_WRAP}>
        <span data-spot-light className={LIGHT} style={lightStyle(22, color)} />
      </span>
      {/* The edge light: the same light, brighter, seen only through a 1.5px ring at the card's edge. */}
      <span aria-hidden="true" className={EDGE_WRAP} style={{ padding: 1.5, ...EDGE_MASK }}>
        <span data-spot-light className={LIGHT} style={lightStyle(95, color)} />
      </span>
      {children}
    </div>
  );
}
