"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { SaveRequest } from "@/lib/agent/common";
import type { DeepDiveReviewRequest } from "@/lib/agent/deep-dive";
import type { MarketReviewRequest } from "@/lib/agent/market";

type Decide = (decision: unknown) => Promise<void>;

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <h2 className="mb-3 text-base font-medium">{title}</h2>
      {children}
    </section>
  );
}

// ------------------------------------------------------- market review

export function MarketReviewCard({ request, decide, busy }: { request: MarketReviewRequest; decide: Decide; busy: boolean }) {
  const [keep, setKeep] = useState<Record<string, boolean>>(Object.fromEntries(request.competitors.map((c) => [c.id, c.included])));
  const [addName, setAddName] = useState("");
  const [addSite, setAddSite] = useState("");
  const kept = request.competitors.filter((c) => c.included && keep[c.id]).length;
  const remove = request.competitors.filter((c) => c.included && !keep[c.id]).map((c) => c.id);
  const add = addName.trim() ? [{ name: addName.trim(), website: addSite.trim() || null }] : [];

  return (
    <Card title={`Review: competitors for ${request.product} in ${request.country}`}>
      <p className="mb-2 text-sm text-muted-foreground">
        Each company was checked on its own website. Untick a company to leave it out, or add one you know.
      </p>
      <ul className="divide-y">
        {request.competitors.map((c) => (
          <li key={c.id} className="flex items-start gap-3 py-2.5">
            <Checkbox
              className="mt-1"
              checked={c.included && keep[c.id]}
              disabled={!c.included}
              onCheckedChange={(v) => setKeep((k) => ({ ...k, [c.id]: Boolean(v) }))}
              aria-label={`Keep ${c.name}`}
            />
            <div className="min-w-0 flex-1 text-sm">
              <span className="font-medium">{c.name}</span>{" "}
              <Badge variant={c.included ? "default" : "secondary"} className="ml-1 text-[11px]">
                {c.included ? "verified" : "left out"}
              </Badge>
              {c.website && <span className="ml-2 text-xs text-muted-foreground">{new URL(c.website).hostname.replace(/^www\./, "")}</span>}
              {c.included ? (
                c.evidence.map((q) => (
                  <p key={q} className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    “{q}”
                  </p>
                ))
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">{c.reason}</p>
              )}
            </div>
          </li>
        ))}
      </ul>
      {request.limitHit && <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">{request.limitHit}</p>}
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr]">
        <Input value={addName} onChange={(e) => setAddName(e.target.value)} placeholder="Add a company, e.g. Jamie" aria-label="Company to add" />
        <Input value={addSite} onChange={(e) => setAddSite(e.target.value)} placeholder="Its website (optional), e.g. meetjamie.ai" aria-label="Website of the company to add" />
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={() => decide({ action: "cancel" })}>
          Cancel research
        </Button>
        <Button
          disabled={busy}
          onClick={() =>
            decide({ action: "approve", remove, add: add.map((a) => ({ ...a, website: a.website && !/^https?:\/\//.test(a.website) ? `https://${a.website}` : a.website })) })
          }
        >
          {add.length ? `Check ${add[0].name} and continue` : `Continue with ${kept} ${kept === 1 ? "company" : "companies"}`}
        </Button>
      </div>
    </Card>
  );
}

// ---------------------------------------------------- deep-dive review

const TYPES = ["competitor", "partner", "supplier", "customer"] as const;

export function DeepDiveReviewCard({ request, decide, busy }: { request: DeepDiveReviewRequest; decide: Decide; busy: boolean }) {
  const [keep, setKeep] = useState<Record<number, boolean>>(Object.fromEntries(request.relationships.map((r) => [r.index, true])));
  const [types, setTypes] = useState<Record<number, string>>(Object.fromEntries(request.relationships.map((r) => [r.index, r.type])));
  const [add, setAdd] = useState("");

  const remove = request.relationships.filter((r) => !keep[r.index]).map((r) => r.index);
  const relabel = request.relationships.filter((r) => keep[r.index] && types[r.index] !== r.type).map((r) => ({ index: r.index, type: types[r.index] }));

  return (
    <Card title={`Review: companies around ${request.company}`}>
      <p className="mb-2 text-sm text-muted-foreground">Untick a company to leave it out, or change how it relates to {request.company}.</p>
      <ul className="divide-y">
        {request.relationships.map((r) => (
          <li key={r.index} className="flex items-start gap-3 py-2.5">
            <Checkbox className="mt-1" checked={keep[r.index]} onCheckedChange={(v) => setKeep((k) => ({ ...k, [r.index]: Boolean(v) }))} aria-label={`Keep ${r.company}`} />
            <div className="min-w-0 flex-1 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.company}</span>
                <select
                  className="rounded-md border bg-background px-1.5 py-0.5 text-xs"
                  value={types[r.index]}
                  onChange={(e) => setTypes((t) => ({ ...t, [r.index]: e.target.value }))}
                  aria-label={`How ${r.company} relates to ${request.company}`}
                >
                  {TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                “{r.quote}” — {r.source}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {request.customerWins.length > 0 && (
        <div className="mt-3 text-sm">
          <p className="mb-1 font-medium">Customer wins</p>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {request.customerWins.map((w) => (
              <li key={w.quote}>
                <span className="text-foreground">{w.customer}</span>
                {!w.named && " (not named by the source)"}: {w.product}
              </li>
            ))}
          </ul>
        </div>
      )}
      {request.limitHit && <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">{request.limitHit}</p>}
      <Input className="mt-3" value={add} onChange={(e) => setAdd(e.target.value)} placeholder="Add a company to look up, e.g. Qualcomm" aria-label="Company to add" />
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={() => decide({ action: "cancel" })}>
          Cancel research
        </Button>
        <Button disabled={busy} onClick={() => decide({ action: "approve", remove, relabel, add: add.trim() ? [add.trim()] : [] })}>
          {add.trim() ? `Look up ${add.trim()} and continue` : "Continue"}
        </Button>
      </div>
    </Card>
  );
}

// ------------------------------------------------- approval to save

export function SaveCard({ request, decide, busy }: { request: SaveRequest; decide: Decide; busy: boolean }) {
  const [title, setTitle] = useState(request.title);
  const counts = Object.entries(request.counts).filter(([, n]) => n > 0);
  return (
    <Card title="Save this report?">
      <p className="mb-3 text-sm text-muted-foreground">
        {counts.map(([k, n]) => `${n} ${k.replace(/([A-Z])/g, " $1").toLowerCase()}`).join(" · ")}
      </p>
      {request.limitHit && <p className="mb-3 text-sm text-amber-700 dark:text-amber-400">{request.limitHit}</p>}
      {request.removed.length > 0 && (
        <details className="mb-2 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Changed or removed by the final check ({request.removed.length})</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            {request.removed.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </details>
      )}
      {request.dropped.length > 0 && (
        <details className="mb-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Left out while researching ({request.dropped.length})</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            {request.dropped.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
        </details>
      )}
      <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} aria-label="Report title" />
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={() => decide({ save: false })}>
          Don&apos;t save
        </Button>
        <Button disabled={busy} onClick={() => decide({ save: true, title })}>
          Save report
        </Button>
      </div>
    </Card>
  );
}
