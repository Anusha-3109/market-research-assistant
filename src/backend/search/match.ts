import { nameKey } from "@/backend/report/changes";
import type { Report } from "@/backend/report/schema";

/**
 * Search across your saved reports (Ctrl+K): reports, competitors and the
 * companies of deep-dives, by name only. Built from what the reports already
 * hold, never from quotes or page text; the matching runs in the browser, so
 * nothing typed into the search reaches the server. No server code here: the
 * browser imports it (the database part is in search.ts).
 */

export type SearchKind = "report" | "competitor" | "company";

export interface SearchItem {
  kind: SearchKind;
  /** What the result shows, e.g. "Otter.ai" or the report's title. */
  name: string;
  /** For a company: its relationship to the report's company (customer, partner, supplier, competitor) or "self". */
  role: string | null;
  runId: string;
  reportTitle: string;
  savedAt: string;
  /** Extra words that find it (a report's product, country, company and market). */
  terms: string[];
}

/** The searchable names of one saved report, each name once per kind. */
export function itemsOf(report: Report, savedAt: string): SearchItem[] {
  const base = { runId: report.runId, reportTitle: report.title, savedAt };
  const items: SearchItem[] = [
    { ...base, kind: "report", name: report.title, role: null, terms: Object.values(report.input).map(String) },
  ];
  const seen = new Set<string>();
  const add = (kind: SearchKind, name: string, role: string | null) => {
    const key = `${kind}:${nameKey(name)}`;
    if (!nameKey(name) || seen.has(key)) return;
    seen.add(key);
    items.push({ ...base, kind, name, role, terms: [] });
  };
  if (report.mode === "market") {
    for (const c of report.body.competitors) if (c.included) add("competitor", c.name, null);
  } else {
    add("company", report.body.company.name, "self");
    for (const r of report.body.relationships) add(r.type === "competitor" ? "competitor" : "company", r.company, r.type);
    for (const w of report.body.customerWins) if (w.customerName) add("company", w.customerName, "customer");
  }
  return items;
}

/** Results for what was typed: every word must appear in the name (or a report's terms), ignoring case and accents. Names that start with it come first. */
export function matchItems(items: SearchItem[], query: string, limit = 30): SearchItem[] {
  const words = query.split(/\s+/).map(nameKey).filter(Boolean);
  if (!words.length) return [];
  const scored = items
    .map((item, order) => {
      const name = nameKey(item.name);
      const all = [name, ...item.terms.map(nameKey)].join(" ");
      if (!words.every((w) => all.includes(w))) return null;
      const score = name.startsWith(words[0]) ? 0 : name.includes(words[0]) ? 1 : 2;
      return { item, score, order };
    })
    .filter((x) => x !== null);
  return scored
    .sort((a, z) => a.score - z.score || a.order - z.order)
    .slice(0, limit)
    .map((x) => x.item);
}
