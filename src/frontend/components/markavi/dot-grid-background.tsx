"use client";

import { useEffect, useRef } from "react";
import { CORAL_DARK, CORAL_LIGHT, glowAt, gridLine, gridSpacing } from "@/frontend/lib/client/dot-grid";

// A calm grid of faint coral dots behind every page. The grid breathes slowly
// (a soft wave of brightness drifts across it), and dots light up and grow
// around the pointer, or a finger on touch screens. Reduced motion shows one
// still frame. The canvas sits behind everything and never takes a click.

const DOT_RADIUS = 1.1;
const GLOW_GROWTH = 1.5; // extra radius under the pointer
const BASE_ALPHA = 0.16;
const BREATH = 0.06; // how much the wave adds or takes away
const GLOW_ALPHA = 0.6;
const FOLLOW = 10; // how quickly the glow catches up with the pointer, per second
const FADE = 4; // how quickly the glow fades in and out, per second
const IDLE_FPS = 30; // the wave alone needs no more

export function DotGridBackground() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let xs: number[] = [];
    let ys: number[] = [];
    let color = CORAL_LIGHT;
    let target: { x: number; y: number } | null = null; // where the pointer is
    const glow = { x: 0, y: 0, strength: 0 }; // where the light is drawn, eased
    let frame = 0;
    let last = 0;
    let lastDraw = 0;

    // Coral for the theme, read again when it changes between light and dark.
    const readColor = () => {
      color = document.documentElement.classList.contains("dark") ? CORAL_DARK : CORAL_LIGHT;
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const spacing = gridSpacing(w);
      xs = gridLine(w, spacing);
      ys = gridLine(h, spacing);
    };

    const draw = (now: number) => {
      ctx.clearRect(0, 0, w, h);
      const wave = still ? 0 : now / 900;
      for (const x of xs) {
        for (const y of ys) {
          const lit = glow.strength > 0 ? glow.strength * glowAt(Math.hypot(x - glow.x, y - glow.y)) : 0;
          const alpha = BASE_ALPHA + BREATH * Math.sin(wave + x / 40 + y / 50) + GLOW_ALPHA * lit;
          ctx.fillStyle = `rgba(${color}, ${alpha})`;
          ctx.beginPath();
          ctx.arc(x, y, DOT_RADIUS + GLOW_GROWTH * lit, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      if (target) {
        if (glow.strength === 0) {
          glow.x = target.x;
          glow.y = target.y;
        }
        const k = Math.min(1, FOLLOW * dt);
        glow.x += (target.x - glow.x) * k;
        glow.y += (target.y - glow.y) * k;
      }
      glow.strength += ((target ? 1 : 0) - glow.strength) * Math.min(1, FADE * dt);
      if (glow.strength < 0.005) glow.strength = 0;
      // With no light on screen, only the slow wave moves: draw less often.
      if (glow.strength === 0 && now - lastDraw < 1000 / IDLE_FPS) return;
      lastDraw = now;
      draw(now);
    };

    readColor();
    resize();

    const onResize = () => {
      resize();
      if (still) draw(0);
    };
    const theme = new MutationObserver(() => {
      readColor();
      if (still) draw(0);
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("resize", onResize);

    if (still) {
      draw(0);
      return () => {
        theme.disconnect();
        window.removeEventListener("resize", onResize);
      };
    }

    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== "touch") target = { x: e.clientX, y: e.clientY };
    };
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) target = { x: t.clientX, y: t.clientY };
    };
    const onAway = () => {
      target = null;
    };
    const onOut = (e: PointerEvent) => {
      if (!e.relatedTarget) target = null; // the pointer left the window
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerout", onOut, { passive: true });
    window.addEventListener("touchstart", onTouch, { passive: true });
    window.addEventListener("touchmove", onTouch, { passive: true });
    window.addEventListener("touchend", onAway, { passive: true });
    window.addEventListener("touchcancel", onAway, { passive: true });
    window.addEventListener("blur", onAway);
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      theme.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerout", onOut);
      window.removeEventListener("touchstart", onTouch);
      window.removeEventListener("touchmove", onTouch);
      window.removeEventListener("touchend", onAway);
      window.removeEventListener("touchcancel", onAway);
      window.removeEventListener("blur", onAway);
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 h-full w-full" />;
}
