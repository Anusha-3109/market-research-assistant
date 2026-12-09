"use client";

import { useEffect, useRef } from "react";
import { hasCrossed, NORMAL_LINE, nextReveal } from "@/frontend/lib/client/reveal";

// Reveal on scroll: each matching element starts faded, slightly smaller and lower,
// then fades in, grows and rises into place once its top passes the trigger line.
// An IntersectionObserver watches the elements (nothing runs on every scroll),
// and an element already above the line counts as crossed, so a fast scroll
// never skips one. With reduced motion the elements are simply shown.
//
// The movement uses the Web Animations API, not inline styles: the page's HTML
// is never changed (so React's hydration of server-rendered cards still
// matches), and once an animation ends nothing is left on the element (no
// transform that would trap fixed menus or create stacking layers).

const HIDDEN: Keyframe = { opacity: 0, transform: "translate3d(0, 40px, 0) scale(0.97)" };
const SHOWN: Keyframe = { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" };
const DURATION = 800;
const EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const STAGGER = 120; // ms between elements revealed together
const MAX_STAGGER = 4;
const ABOVE = 1_000_000; // px the observer reaches above the view

type Props = React.HTMLAttributes<HTMLDivElement> & {
  /** CSS selector for the elements to reveal, inside this wrapper. */
  items: string;
  /** Where the trigger line sits, as a share of the view's height. */
  line?: number;
  /** Hide again below the line and play on every crossing. */
  everyTime?: boolean;
};

function inFixedLayer(el: HTMLElement, root: HTMLElement): boolean {
  for (let n = el.parentElement; n && n !== root; n = n.parentElement) {
    if (getComputedStyle(n).position === "fixed") return true;
  }
  return false;
}

export function ScrollReveal({ items, line = NORMAL_LINE, everyTime = false, children, ...rest }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root || typeof IntersectionObserver === "undefined" || typeof root.animate !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const shown = new WeakSet<HTMLElement>();
    const seen = new WeakSet<HTMLElement>();
    const holds = new Map<HTMLElement, Animation>(); // the hidden state, held until shown
    const running = new Set<Animation>();

    const hide = (el: HTMLElement) => {
      holds.get(el)?.cancel();
      holds.set(el, el.animate([HIDDEN, HIDDEN], { duration: 0, fill: "forwards" }));
    };

    const show = (el: HTMLElement, delay: number) => {
      // "backwards" keeps it hidden while it waits its turn; with no "forwards"
      // fill, the element is back to its own styles once the reveal ends.
      const reveal = el.animate([HIDDEN, SHOWN], { duration: DURATION, delay, easing: EASING, fill: "backwards" });
      running.add(reveal);
      reveal.onfinish = reveal.oncancel = () => running.delete(reveal);
      holds.get(el)?.cancel();
      holds.delete(el);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        let batch = 0;
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          const crossed = hasCrossed(entry.boundingClientRect.top, window.innerHeight, line);
          const step = nextReveal(crossed, shown.has(el), everyTime);
          if (step === "show") {
            show(el, Math.min(batch++, MAX_STAGGER) * STAGGER);
            shown.add(el);
            if (!everyTime) observer.unobserve(el);
          } else if (step === "hide") {
            hide(el);
            shown.delete(el);
          }
        }
      },
      // The bottom margin puts the observer's edge on the trigger line, and the
      // huge top margin makes everything above the view count as inside, so
      // the line is the only edge: a short element that one fast scroll
      // carries from below the line to above the view is still reported.
      { rootMargin: `${ABOVE}px 0px -${Math.round((1 - line) * 100)}% 0px`, threshold: 0 },
    );

    const register = (el: HTMLElement) => {
      if (seen.has(el)) return;
      seen.add(el);
      // Only the innermost matches move (a card holding sections lets its
      // sections reveal one by one), and nothing inside a fixed layer such
      // as the Ask chat card.
      if (el.querySelector(items) || inFixedLayer(el, root)) return;
      hide(el);
      observer.observe(el);
    };

    const scan = () => root.querySelectorAll<HTMLElement>(items).forEach(register);
    scan();
    // Cards can appear later (a report arriving, a tab shown again).
    const mutations = new MutationObserver(scan);
    mutations.observe(root, { childList: true, subtree: true });

    return () => {
      mutations.disconnect();
      observer.disconnect();
      holds.forEach((a) => a.cancel());
      running.forEach((a) => a.cancel());
    };
  }, [items, line, everyTime]);

  return (
    <div ref={ref} {...rest}>
      {children}
    </div>
  );
}
