"use client";

import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/frontend/components/i18n-provider";
import { usePicturesAllowed } from "@/frontend/components/markavi/pictures-context";
import { Cite } from "@/frontend/components/markavi/report-view";
import { localeOf } from "@/backend/i18n/languages";
import { nameKey } from "@/backend/report/changes";
import type { MarketReport } from "@/backend/report/schema";

type Competitor = MarketReport["body"]["competitors"][number];

const period = (p: string | null) => (p ? p.replace("per_", "per ").replace("_", " ") : "");
const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** The competitor's logo from its own site; its first letter until the logo loads, or when there is none. */
function Logo({ runId, competitor }: { runId: string; competitor: Competitor }) {
  const pictures = usePicturesAllowed();
  const [state, setState] = useState<"loading" | "shown" | "none">(competitor.website && pictures ? "loading" : "none");
  return (
    <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-sm font-semibold text-muted-foreground">
      {state !== "shown" && <span aria-hidden="true">{competitor.name.slice(0, 1).toUpperCase()}</span>}
      {competitor.website && state !== "none" && (
        // eslint-disable-next-line @next/next/no-img-element -- served by our own route, which checks the picture
        <img
          src={`/api/runs/${encodeURIComponent(runId)}/competitors/${encodeURIComponent(competitor.id)}/logo`}
          alt=""
          loading="lazy"
          onLoad={(e) => setState(e.currentTarget.naturalWidth > 0 ? "shown" : "none")}
          onError={() => setState("none")}
          className={`absolute inset-0 size-full bg-white object-contain p-1 ${state === "shown" ? "" : "opacity-0"}`}
        />
      )}
    </span>
  );
}

/** The included competitors as a grid of cards: logo, name, website and price tiers, each with its source. */
export function CompetitorCards({ report }: { report: MarketReport }) {
  const { t, language } = useI18n();
  const included = report.body.competitors.filter((c) => c.included);
  const num = (n: number) => n.toLocaleString(localeOf(language), { maximumFractionDigits: 2 });
  if (!included.length) return null;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {included.map((c) => {
        const prices = report.body.prices.filter((p) => p.competitorId === c.id && p.status === "found" && p.amount !== null);
        return (
          <li key={c.id} data-find={nameKey(c.name)} className="flex flex-col gap-3 rounded-lg border bg-card p-3">
            <div className="flex items-center gap-3">
              <Logo runId={report.runId} competitor={c} />
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {c.name}
                  {c.sellsInCountry && <Cite fact={c.sellsInCountry} report={report} />}
                </p>
                {c.website && (
                  <a href={c.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline">
                    {host(c.website)} <ExternalLink className="size-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
            {prices.length ? (
              <ul className="space-y-1 border-t pt-2 text-sm">
                {prices.map((p, i) => (
                  <li key={`${p.plan}-${i}`} className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 break-words text-muted-foreground">{p.plan}</span>
                    <span className="shrink-0 text-right">
                      {num(p.amount as number)} {p.currency} {period(p.period)}
                      {p.fact && <Cite fact={p.fact} report={report} />}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="border-t pt-2 text-sm text-muted-foreground">{t("report.cardNoPrices")}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
