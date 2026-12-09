"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useT } from "@/frontend/components/i18n-provider";
import { AskRobotIcon } from "@/frontend/components/markavi/ask-robot-icon";
import { Diagram, flowDiagram } from "@/frontend/components/markavi/how-it-works";
import type { MessageKey } from "@/backend/i18n/en";

/** Each box explains itself in a panel beside the diagram when the mouse is over it. Panel text comes from the word lists. */
type Kind = "market" | "deep";
type Info = { title: MessageKey; does: MessageKey; uses: MessageKey; yours?: boolean; plan?: MessageKey[]; timings?: Timing[] };
/** One sample run: seconds per step, or "you" when the step waits for the user. */
type Timing = { label: MessageKey; seconds: number | "you" };

const SAMPLE_TIMINGS: Timing[] = [
  { label: "flow.t.plan", seconds: 6 },
  { label: "flow.t.find", seconds: 36 },
  { label: "flow.t.verify", seconds: 22 },
  { label: "flow.t.review", seconds: "you" },
  { label: "flow.t.read", seconds: 18 },
  { label: "flow.t.market", seconds: 44 },
  { label: "flow.t.eu", seconds: 4 },
  { label: "flow.t.write", seconds: 30 },
  { label: "flow.t.final", seconds: 12 },
  { label: "flow.t.save", seconds: "you" },
];
/** Time each box stays in the panel during the walk. */
const WALK_MS = 2500;
/** The app's robot without its ring, drawn inside the box being walked through. Same drawing as AskRobotIcon. */
/** The walk colour (purple, as in the recording). */
const WALK_COLOR = "#5B4BD6";
const ROBOT_PARTS =`<line x1="32" y1="14" x2="32" y2="19" stroke="#1F3550" stroke-width="2"/><circle cx="32" cy="12.5" r="2.4" fill="#E2553A"/><rect x="16.5" y="25" width="4" height="9" rx="1.5" fill="#E07A5F"/><rect x="43.5" y="25" width="4" height="9" rx="1.5" fill="#E07A5F"/><rect x="20" y="19" width="24" height="21" rx="5" fill="#1F3550"/><rect x="24" y="24" width="5" height="4" rx="1.5" fill="#7FD3F7"/><rect x="35" y="24" width="5" height="4" rx="1.5" fill="#7FD3F7"/><rect x="25" y="41" width="14" height="3" rx="1.5" fill="#1F3550"/>`;
const LONGEST =Math.max(...SAMPLE_TIMINGS.flatMap((t) => (typeof t.seconds === "number" ? [t.seconds] : [])));

const MARKET: Record<string, Info> = {
  A: { title: "flow.m.A.t", does: "flow.m.A.d", uses: "flow.use.input" },
  B: {
    title: "flow.m.B.t",
    does: "flow.m.B.d",
    uses: "flow.use.modelSmall",
    plan: ["flow.plan1", "flow.plan2", "flow.plan3"],
    timings: SAMPLE_TIMINGS,
  },
  C: { title: "flow.m.C.t", does: "flow.m.C.d", uses: "flow.use.search" },
  D: { title: "flow.m.D.t", does: "flow.m.D.d", uses: "flow.use.pages" },
  E: { title: "flow.review.t", does: "flow.m.E.d", uses: "flow.you", yours: true },
  F: { title: "flow.m.F.t", does: "flow.m.F.d", uses: "flow.use.pages" },
  G: { title: "flow.m.G.t", does: "flow.m.G.d", uses: "flow.use.searchPages" },
  H: { title: "flow.m.H.t", does: "flow.m.H.d", uses: "flow.use.model" },
  I: { title: "flow.t.final", does: "flow.final.d", uses: "flow.use.code" },
  J: { title: "flow.approve.t", does: "flow.approve.d", uses: "flow.you", yours: true },
  K: { title: "flow.saved.t", does: "flow.saved.d", uses: "flow.use.saved" },
};

const DEEP: Record<string, Info> = {
  A: { title: "flow.d.A.t", does: "flow.d.A.d", uses: "flow.use.input" },
  B: { title: "flow.d.B.t", does: "flow.d.B.d", uses: "flow.use.sec" },
  C: { title: "flow.d.C.t", does: "flow.d.C.d", uses: "flow.use.secReleases" },
  D: { title: "flow.d.D.t", does: "flow.d.D.d", uses: "flow.use.code" },
  E: { title: "flow.d.E.t", does: "flow.d.E.d", uses: "flow.use.secSearch" },
  F: { title: "flow.review.t", does: "flow.d.F.d", uses: "flow.you", yours: true },
  G: { title: "flow.d.G.t", does: "flow.d.G.d", uses: "flow.use.model" },
  H: { title: "flow.t.final", does: "flow.final.d", uses: "flow.use.code" },
  I: { title: "flow.approve.t", does: "flow.approve.d", uses: "flow.you", yours: true },
  J: { title: "flow.saved.t", does: "flow.saved.d", uses: "flow.use.saved" },
};

const INFO: Record<Kind, Record<string, Info>> = { market: MARKET, deep: DEEP };

/** The file, and the workflow node in it, that runs each box. */
const SOURCE: Record<Kind, Record<string, string>> = {
  market: {
    A: "src/backend/agent/validate-input.ts · checkMarketInput",
    B: "src/backend/agent/market.ts · plan",
    C: "src/backend/agent/market.ts · find_candidates",
    D: "src/backend/agent/market.ts · verify",
    E: "src/backend/agent/market.ts · review",
    F: "src/backend/agent/market.ts · read_prices",
    G: "src/backend/agent/market.ts · market_research",
    H: "src/backend/agent/market.ts · write",
    I: "src/backend/agent/common.ts · checkAndRepair",
    J: "src/backend/agent/common.ts · saveNode",
    K: "src/backend/agent/common.ts · saveNode",
  },
  deep: {
    A: "src/backend/agent/validate-input.ts · checkDeepDiveInput",
    B: "src/backend/agent/deep-dive.ts · resolve_company",
    C: "src/backend/agent/deep-dive.ts · read_revenue",
    D: "src/backend/agent/deep-dive.ts · read_revenue",
    E: "src/backend/agent/deep-dive.ts · find_relationships",
    F: "src/backend/agent/deep-dive.ts · review",
    G: "src/backend/agent/deep-dive.ts · write_openings",
    H: "src/backend/agent/common.ts · checkAndRepair",
    I: "src/backend/agent/common.ts · saveNode",
    J: "src/backend/agent/common.ts · saveNode",
  },
};
const NAME: Record<Kind, MessageKey> = { market: "start.market", deep: "start.deepDive" };

export function FlowPreview() {
  const t = useT();
  const [kind, setKind] = useState<Kind>("market");
  const [key, setKey] = useState<string | null>(null);
  const [walking, setWalking] = useState(false);

  // While walking, the panel moves to the next box every WALK_MS and stops at the last one.
  useEffect(() => {
    if (!walking) return;
    const names = Object.keys(INFO[kind]);
    let ticks = 0;
    const id = setInterval(() => {
      ticks += 1;
      setKey(names[ticks]);
      if (ticks >= names.length - 1) {
        clearInterval(id);
        setWalking(false);
      }
    }, WALK_MS);
    return () => clearInterval(id);
  }, [walking, kind]);

  // The box being walked through gets the walk colour, the robot, and its outgoing arrow is coloured too (as in the recording).
  // The colour is set inline with !important: Mermaid colours each box with its own !important rules, which a stylesheet cannot beat.
  const diagramRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = diagramRef.current;
    if (!root) return;
    const paintOne = (s: SVGElement, on: boolean, width: string) => {
      if (on) {
        s.style.setProperty("stroke", WALK_COLOR, "important");
        s.style.setProperty("stroke-width", width, "important");
      } else {
        s.style.removeProperty("stroke");
        s.style.removeProperty("stroke-width");
      }
    };
    // A box's outline is its rect, path or polygon; an arrow is itself the path.
    const paintBox = (node: Element, on: boolean) => node.querySelectorAll<SVGElement>("rect, path, polygon").forEach((s) => paintOne(s, on, "3px"));
    root.querySelectorAll(".walk-robot").forEach((el) => el.remove());
    root.querySelectorAll("g.node").forEach((node) => {
      const m = node.id.match(/flowchart-([A-Z])-\d+$/);
      const on = Boolean(key && m && m[1] === key);
      node.classList.toggle("walk-active", on);
      paintBox(node, on);
      if (on) {
        const b = (node as SVGGraphicsElement).getBBox();
        node.insertAdjacentHTML("beforeend", `<g class="walk-robot" transform="translate(${b.x + b.width - 30} ${b.y - 22}) scale(0.6)">${ROBOT_PARTS}</g>`);
      }
    });
    root.querySelectorAll<SVGElement>("g.edgePaths path").forEach((p) => {
      const m = p.id.match(/L_([A-Z])_[A-Z]_/);
      const on = Boolean(key && m && m[1] === key);
      p.classList.toggle("walk-edge", on);
      paintOne(p, on, "2.5px");
    });
  }, [key, kind]);

  // Mermaid gives each box an id like "flowchart-B-3"; the letter is the box's name in flowDiagram.
  function onOver(e: MouseEvent<HTMLDivElement>) {
    if (walking) return;
    const node = (e.target as Element).closest("g.node");
    const m = node?.id.match(/flowchart-([A-Z])-\d+$/);
    if (m) setKey(m[1]);
  }

  const info = key ? INFO[kind][key] : null;
  const keys = Object.keys(INFO[kind]);
  const count = keys.length;
  const n = key ? keys.indexOf(key) + 1 : 0;
  const nextKey = key ? keys[n] : undefined;
  const nextTitle = nextKey ? t(INFO[kind][nextKey].title) : t("flow.end");

  /** Starts the walk from the first box; pressing again stops it. */
  function toggleWalk() {
    if (walking) {
      setWalking(false);
      return;
    }
    setKey(keys[0]);
    setWalking(true);
  }

  return (
    <div className="surface-card p-4">
      <div className="flex flex-wrap gap-2">
        {(["market", "deep"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setKind(k);
              setKey(null);
              setWalking(false);
            }}
            aria-pressed={k === kind}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${k === kind ? "bg-primary text-primary-foreground" : "border"}`}
          >
            {t(NAME[k])}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,280px)] md:items-start">
        <div ref={diagramRef} onMouseOver={onOver} onMouseLeave={() => setKey(null)} className="min-w-0">
          <Diagram key={kind} code={flowDiagram(kind, t)} label={t(kind === "market" ? "how.marketLabel" : "how.deepLabel")} />
        </div>

        <aside aria-live="polite" className={`select-none rounded-xl p-4 transition-colors md:sticky md:top-6 ${walking ? "bg-[#5B4BD6]/10 ring-2 ring-[#5B4BD6]" : "bg-muted/50"}`}>
          {info ? (
            <>
              <div className="flex items-center gap-3">
                <AskRobotIcon size={44} />
                <p className="text-xs text-muted-foreground">{t("flow.step", { n, count, name: t(NAME[kind]) })}</p>
              </div>
              <p className="mt-1 text-base font-medium">{t(info.title)}</p>
              <p className="mt-2 break-all rounded-md border bg-card px-2 py-1 font-mono text-[11px] text-muted-foreground">{SOURCE[kind][key!]}</p>
              <p className="mt-2 text-sm leading-relaxed">{t(info.does)}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <span className="rounded-full border bg-card px-3 py-1 text-xs shadow-sm">{t("flow.uses", { uses: t(info.uses) })}</span>
                <span className="rounded-full border bg-card px-3 py-1 text-xs shadow-sm">{t("flow.then", { next: nextTitle })}</span>
                <span className="rounded-full border bg-card px-3 py-1 text-xs shadow-sm">{t(info.yours ? "flow.waitsYou" : "flow.runsAlone")}</span>
              </div>
              {info.plan && (
                <div className="mt-3 border-t pt-3">
                  <p className="text-xs text-muted-foreground">{t("flow.planTitle")}</p>
                  <ol className="mt-1 list-decimal space-y-1 pl-4 text-sm">
                    {info.plan.map((p) => (
                      <li key={p}>{t(p)}</li>
                    ))}
                  </ol>
                </div>
              )}
              {info.timings && (
                <div className="mt-3 border-t pt-3">
                  <p className="text-xs text-muted-foreground">{t("flow.timeTitle")}</p>
                  <ul className="mt-2 space-y-2 text-xs">
                    {info.timings.map((step) => {
                      const current = step.label === "flow.t.plan";
                      return (
                        <li key={step.label} className="grid grid-cols-[88px_1fr_36px] items-center gap-2">
                          <span className={current ? "font-medium" : "text-muted-foreground"}>{t(step.label)}</span>
                          {typeof step.seconds === "number" ? (
                            <span className="h-2 rounded-full bg-muted" aria-hidden="true">
                              <span className={`block h-2 rounded-full ${current ? "bg-foreground" : "bg-muted-foreground/40"}`} style={{ width: `${(step.seconds / LONGEST) * 100}%` }} />
                            </span>
                          ) : (
                            <span className="text-muted-foreground">{t("flow.you")}</span>
                          )}
                          <span className="whitespace-nowrap text-right tabular-nums">{typeof step.seconds === "number" ? t("flow.seconds", { s: step.seconds }) : ""}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t("flow.hover")}</p>
          )}
          <button type="button" onClick={toggleWalk} aria-pressed={walking} className="mt-4 w-full rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
            {walking ? t("flow.pause") : t("flow.walk")}
          </button>
        </aside>
      </div>
    </div>
  );
}
