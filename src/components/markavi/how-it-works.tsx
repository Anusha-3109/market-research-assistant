"use client";

import type { ToolName } from "@/lib/sources/switches";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useT } from "@/components/i18n-provider";
import type { MessageKey, Translate } from "@/lib/i18n/translate";

/** The numbers the page states, from the app's own settings and the saved evaluation (never typed into the text). */
export interface HowItWorksFacts {
  searches: number;
  pages: number;
  minutes: number;
  runCostUsd: number;
  dailyRuns: number;
  dailyCostUsd: number;
  companiesFound: number | null;
  marketCostUsd: number | null;
  deepDiveCostUsd: number | null;
}

/** Mermaid text for both flows; the step names come from the word list, so the diagram follows the language. */
export function flowDiagram(kind: "overview" | "market" | "deep", t: Translate): string {
  // Quotes keep Mermaid from reading brackets or commas in a translated step name as syntax.
  const q = (key: MessageKey) => `"${t(key).replace(/"/g, "'")}"`;
  const style = ["  classDef you fill:#FAEEDA,stroke:#BA7517,color:#633806", "  classDef code fill:#E1F5EE,stroke:#0F6E56,color:#085041"];
  if (kind === "overview") {
    return [
      "flowchart LR",
      `  A([${q("how.flow.input")}]) --> B[${q("how.flow.inputCheck")}]`,
      `  B -- ${q("how.flow.turnedBack")} --> M([${q("how.flow.why")}])`,
      `  B --> W[${q("how.flow.workflow")}]`,
      `  W <--> T[${q("how.flow.tools")}]`,
      `  W --> R{{${q("how.flow.review")}}}`,
      "  R --> W",
      `  W --> C[${q("how.flow.finalCheck")}]`,
      `  C --> S{{${q("how.flow.approve")}}}`,
      `  S --> O([${q("how.flow.report")}])`,
      ...style,
      "  class R,S you",
      "  class C code",
    ].join("\n");
  }
  if (kind === "market") {
    return [
      "flowchart TD",
      `  A[${q("how.m.input")}] --> B[${q("how.m.plan")}]`,
      `  B --> C[${q("how.m.candidates")}]`,
      `  C --> D[${q("how.m.check")}]`,
      `  D --> E{{${q("how.m.review")}}}`,
      `  E --> F[${q("how.m.prices")}]`,
      `  F --> G[${q("how.m.figures")}]`,
      `  G --> H[${q("how.m.analysis")}]`,
      `  H --> I[${q("how.flow.finalCheck")}]`,
      `  I --> J{{${q("how.flow.approve")}}}`,
      `  J --> K[(${q("how.m.saved")})]`,
      `  D -. ${q("how.m.limits")} .-> E`,
      ...style,
      "  class E,J you",
      "  class D,I code",
    ].join("\n");
  }
  return [
    "flowchart TD",
    `  A[${q("how.d.input")}] --> B[${q("how.d.sec")}]`,
    `  B --> C[${q("how.d.revenue")}]`,
    `  C --> D[${q("how.d.recurring")}]`,
    `  D --> E[${q("how.d.companies")}]`,
    `  E --> F{{${q("how.d.review")}}}`,
    `  F --> G[${q("how.d.openings")}]`,
    `  G --> H[${q("how.flow.finalCheck")}]`,
    `  H --> I{{${q("how.flow.approve")}}}`,
    `  I --> J[(${q("how.m.saved")})]`,
    ...style,
    "  class F,I you",
    "  class D,H code",
  ].join("\n");
}

/** Whether the page is dark now; changes when the theme menu (or the device's setting) switches it. */
function subscribeDark(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}
const darkNow = () => document.documentElement.classList.contains("dark");

function Diagram({ code, label }: { code: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [failed, setFailed] = useState(false);
  // Drawn again in the other colours when the theme changes.
  const dark = useSyncExternalStore(subscribeDark, darkNow, () => false);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        // "strict": no links, scripts or HTML in a diagram.
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "neutral", flowchart: { curve: "basis", useMaxWidth: true } });
        const { svg } = await mermaid.render(`flow${id}${dark ? "d" : "l"}`, code);
        if (alive && ref.current) ref.current.innerHTML = svg;
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [code, id, dark]);
  return (
    <figure role="img" aria-label={label} className="overflow-x-auto">
      {failed ? <p className="text-sm text-muted-foreground">{label}</p> : <div ref={ref} className="flex justify-center [&_svg]:max-w-full" />}
    </figure>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border p-4">
      <h3 className="mb-2 text-sm font-medium">{title}</h3>
      {children}
    </div>
  );
}

const List = ({ items }: { items: string[] }) => (
  <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
    {items.map((x) => (
      <li key={x}>{x}</li>
    ))}
  </ul>
);

function Table({ head, rows }: { head: string[]; rows: (string | React.ReactNode)[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            {head.map((h) => (
              <th key={h} className="border-b py-1.5 pr-3 font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b last:border-0 align-top">
              {r.map((c, j) => (
                <td key={j} className="py-1.5 pr-3">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Settings, How it works: the flow, the tools, the workflow, where the data comes from, the checks, and good to know. */
export function HowItWorks({ facts, disabledTools = [] }: { facts: HowItWorksFacts; disabledTools?: ToolName[] }) {
  const t = useT();
  const [flow, setFlow] = useState<"market" | "deep">("market");
  const usd = (n: number) => `$${n.toFixed(2)}`;
  const code = (s: string) => <code className="rounded bg-muted px-1 py-0.5 text-xs">{s}</code>;
  const steps: MessageKey[] = ["how.n1", "how.n2", "how.n3", "how.n4", "how.n5", "how.n6"];
  return (
    <div className="space-y-5">
      <section className="surface-card p-5">
        <h2 className="font-medium">{t("how.fromInput")}</h2>
        <Diagram code={flowDiagram("overview", t)} label={t("how.overviewLabel")} />
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
          {steps.map((k) => {
            const [title, ...rest] = t(k).split(". ");
            return (
              <li key={k}>
                <span className="font-medium">{title}.</span> <span className="text-muted-foreground">{rest.join(". ")}</span>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="surface-card p-5">
        <h2 className="mb-3 font-medium">{t("how.tools")}</h2>
        {disabledTools.length > 0 && (
          <p role="status" className="mb-3 rounded-lg border bg-muted/60 px-3 py-2 text-sm">
            {t("how.toolsOff", { tools: disabledTools.map((tool) => t(`tools.name.${tool}` as MessageKey)).join(", ") })}
          </p>
        )}
        <Table
          head={[t("how.tool"), t("how.main"), t("how.ifFails")]}
          rows={[
            [code("search"), t("how.tool.search"), t("how.tool.searchBackup")],
            [code("search (news)"), t("how.tool.news"), t("how.tool.newsBackup")],
            [code("readPage"), t("how.tool.page"), t("how.tool.pageBackup")],
            [code("sec"), t("how.tool.sec"), "—"],
            [code("companyBasics"), t("how.tool.basics"), "—"],
            [code("model"), t("how.tool.model"), t("how.tool.modelBackup")],
          ]}
        />
      </section>

      <section className="surface-card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">{t("how.workflow")}</h2>
          <div role="tablist" aria-label={t("how.workflow")} className="flex gap-1 rounded-lg border bg-card p-1 text-xs">
            {(["market", "deep"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={flow === k}
                onClick={() => setFlow(k)}
                className={`rounded-md px-2.5 py-1 ${flow === k ? "pill-on" : "text-muted-foreground hover:text-foreground"}`}
              >
                {t(k === "market" ? "start.market" : "start.deepDive")}
              </button>
            ))}
          </div>
        </div>
        <Diagram key={flow} code={flowDiagram(flow, t)} label={t(flow === "market" ? "how.marketLabel" : "how.deepLabel")} />
        <p className="mt-2 text-xs text-muted-foreground">{t("how.legend")}</p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <Card title={t("how.whyFixed")}>
            <List items={[t("how.why1"), t("how.why2"), t("how.why3")]} />
          </Card>
          <Card title={t("how.limitsTitle")}>
            <List
              items={[
                t("how.limitRun", { searches: facts.searches, pages: facts.pages, minutes: facts.minutes, cost: usd(facts.runCostUsd) }),
                t("how.limitDay", { runs: facts.dailyRuns, cost: usd(facts.dailyCostUsd) }),
                t("how.limitKeeps"),
              ]}
            />
          </Card>
        </div>
      </section>

      <section className="surface-card p-5">
        <h2 className="mb-3 font-medium">{t("how.data")}</h2>
        <Table
          head={[t("how.dataCol"), t("how.main"), t("how.backup")]}
          rows={[
            [t("how.data.competitors"), t("how.data.competitorsMain"), t("how.data.competitorsBackup")],
            [t("how.data.prices"), t("how.data.pricesMain"), t("how.data.pricesBackup")],
            [t("how.data.figures"), t("how.data.figuresMain"), t("how.data.figuresBackup")],
            [t("how.data.revenue"), t("how.data.revenueMain"), "—"],
            [t("how.data.relations"), t("how.data.relationsMain"), t("how.data.relationsBackup")],
          ]}
        />
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <Card title={t("how.honest")}>
            <List items={[t("how.honest1"), t("how.honest2"), t("how.honest3"), t("how.honest4"), t("how.honest5")]} />
          </Card>
          <Card title={t("how.safety")}>
            <List items={[t("how.safety1"), t("how.safety2"), t("how.safety3"), t("how.safety4")]} />
          </Card>
        </div>
      </section>

      <section className="surface-card p-5">
        <h2 className="mb-2 font-medium">{t("how.goodToKnow")}</h2>
        <List
          items={[
            ...(facts.marketCostUsd !== null && facts.deepDiveCostUsd !== null
              ? [t("how.good1", { market: `$${facts.marketCostUsd.toFixed(2)}`, deep: `$${facts.deepDiveCostUsd.toFixed(2)}` })]
              : []),
            ...(facts.companiesFound !== null ? [t("how.good2", { pct: facts.companiesFound })] : []),
            t("how.good3"),
            t("how.good4"),
          ]}
        />
      </section>
    </div>
  );
}
