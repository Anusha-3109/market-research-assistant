import type { Client } from "@libsql/client";

/**
 * A run's progress in plain words, from its usage record (one row per step).
 * The run view polls this while a run works in the background.
 */

export interface ProgressLine {
  /** The step's name in the usage record (e.g. web_search), so the page can show it in its language. */
  step: string;
  label: string;
  count: number;
}

export interface Progress {
  /** What the run did so far, grouped: "Searched the web", 5. */
  lines: ProgressLine[];
  /** The most recent step, for "Now: …". */
  latest: string | null;
}

export const PROGRESS_LABELS: Record<string, string> = {
  plan_searches: "Planned searches",
  web_search: "Searched the web",
  news_search: "Searched the news",
  page_reading: "Read pages",
  find_candidates: "Listed candidate companies",
  find_more_candidates: "Listed more candidate companies",
  verify_competitor: "Checked a company on its own site",
  verify_country_again: "Asked again for proof of selling in the country",
  verify_country_legal: "Read a legal notice",
  read_prices: "Read prices",
  market_figures: "Collected market figures and trends",
  write_analysis: "Wrote the analysis",
  repair_analysis: "Repaired the analysis",
  SEC_company_lookup: "Found the company at SEC",
  SEC_filings_list: "Listed SEC filings",
  SEC_filing_documents: "Looked for press releases",
  SEC_document: "Read SEC documents",
  SEC_reported_revenue: "Read reported revenue (SEC)",
  one_off_revenue: "Looked for one-off revenue",
  competition_section: "Read the 10-K Competition section",
  customers_partners_events: "Read customers, partners and events",
  classify_added_company: "Looked up a company you added",
  openings_and_risks: "Wrote openings and risks",
  company_basics: "Looked up company basics",
};

export async function runProgress(db: Client, runId: string): Promise<Progress> {
  const { rows } = await db.execute({
    sql: `SELECT step, status FROM usage_events WHERE run_id = ? ORDER BY created_at, rowid`,
    args: [runId],
  });
  const lines: ProgressLine[] = [];
  let latest: string | null = null;
  for (const row of rows) {
    if (row.status !== "ok") continue; // failed attempts of a backup are not progress
    const step = String(row.step);
    const label = PROGRESS_LABELS[step] ?? step.replace(/_/g, " ");
    const line = lines.find((l) => l.label === label);
    if (line) line.count++;
    else lines.push({ step, label, count: 1 });
    latest = label;
  }
  return { lines, latest };
}
