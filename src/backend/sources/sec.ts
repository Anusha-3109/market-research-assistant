import { safeFetch, type FetchImpl } from "@/backend/net/safe-fetch";
import { htmlToText } from "@/backend/sources/html";
import { capText, failureFromStatus, ProviderError, type PageContent } from "@/backend/sources/types";

/**
 * SEC EDGAR, the free official source for US listed companies.
 *
 * SEC's rules for automated access: every request names the app and a
 * contact email in the User-Agent, and no more than 10 requests per second.
 * https://www.sec.gov/os/accessing-edgar-data
 */

export interface CompanyRef {
  cik: string; // without leading zeros, e.g. "1768267"
  ticker: string;
  name: string;
}

export interface FilingRef {
  cik: string;
  accessionNumber: string; // with dashes, e.g. 0001628280-26-005491
  form: string;
  filingDate: string;
  reportDate: string | null;
  primaryDocument: string;
  description: string | null;
  /** The main document of the filing. */
  url: string;
  /** The filing's folder, listing all its documents (exhibits included). */
  folderUrl: string;
}

/** A filing found by SEC full-text search: its main document. */
export interface FilingHit {
  cik: string; // without leading zeros
  company: string; // as SEC lists it, without the ticker and CIK ("Cerence Inc.")
  form: string;
  accessionNumber: string;
  filedOn: string;
  url: string;
}

export interface ReportedFigure {
  concept: string;
  label: string;
  value: number;
  unit: string;
  start: string | null;
  end: string;
  form: string;
  filed: string;
  accessionNumber: string;
  fiscalYear: number | null;
  fiscalPeriod: string | null;
}

/** XBRL concepts that companies use for total revenue, most specific first. */
export const REVENUE_CONCEPTS = [
  "RevenueFromContractWithCustomerExcludingAssessedTax",
  "Revenues",
  "SalesRevenueNet",
  "RevenueFromContractWithCustomerIncludingAssessedTax",
];

export interface SecClientOptions {
  userAgent: string;
  fetchImpl?: FetchImpl;
  /** Minimum time between requests; 110 ms keeps below SEC's 10 per second. */
  minIntervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const pad = (cik: string) => cik.replace(/^0+/, "").padStart(10, "0");

export class SecClient {
  private lastRequest = Number.NEGATIVE_INFINITY;
  private queue: Promise<void> = Promise.resolve();
  private tickers: Map<string, CompanyRef> | null = null;
  private readonly minInterval: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: SecClientOptions) {
    if (!/\S+@\S+\.\S+/.test(options.userAgent)) {
      throw new ProviderError("sec_edgar", "not_configured", "SEC_EDGAR_USER_AGENT must contain an app name and a contact email.");
    }
    this.minInterval = options.minIntervalMs ?? 110;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Requests one at a time, spaced to respect SEC's rate limit. */
  private async request(url: string, maxBytes = 20 * 1024 * 1024): Promise<string> {
    const turn = this.queue.then(async () => {
      const wait = this.lastRequest + this.minInterval - this.now();
      if (wait > 0) await this.sleep(wait);
      this.lastRequest = this.now();
    });
    this.queue = turn.catch(() => undefined);
    await turn;

    let response;
    try {
      response = await safeFetch(
        url,
        { headers: { "User-Agent": this.options.userAgent, Accept: "application/json, text/html" }, timeoutMs: 30_000, maxBytes },
        this.options.fetchImpl,
      );
    } catch (error) {
      throw new ProviderError("sec_edgar", "unavailable", error instanceof Error ? error.message : "request failed");
    }
    if (response.status >= 400) {
      throw new ProviderError("sec_edgar", response.status === 404 ? "no_results" : failureFromStatus(response.status), `HTTP ${response.status} for ${url}`);
    }
    return response.text;
  }

  private async json<T>(url: string): Promise<T> {
    const text = await this.request(url);
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ProviderError("sec_edgar", "bad_response", `not JSON: ${url}`);
    }
  }

  /** Finds a listed company by ticker (e.g. "CRNC"). */
  async lookupTicker(ticker: string): Promise<CompanyRef> {
    if (!this.tickers) {
      const data = await this.json<Record<string, { cik_str: number; ticker: string; title: string }>>(
        "https://www.sec.gov/files/company_tickers.json",
      );
      this.tickers = new Map(
        Object.values(data).map((c) => [c.ticker.toUpperCase(), { cik: String(c.cik_str), ticker: c.ticker.toUpperCase(), name: c.title }]),
      );
    }
    const found = this.tickers.get(ticker.trim().toUpperCase().replace(/^\$/, ""));
    if (!found) throw new ProviderError("sec_edgar", "no_results", `no SEC-registered company has the ticker "${ticker}"`);
    return found;
  }

  /** The company's recent filings, newest first, optionally only some forms. */
  async listFilings(cik: string, forms?: string[], limit = 10): Promise<FilingRef[]> {
    const data = await this.json<{
      filings?: {
        recent?: {
          accessionNumber: string[];
          form: string[];
          filingDate: string[];
          reportDate: string[];
          primaryDocument: string[];
          primaryDocDescription: string[];
        };
      };
    }>(`https://data.sec.gov/submissions/CIK${pad(cik)}.json`);
    const recent = data.filings?.recent;
    if (!recent) throw new ProviderError("sec_edgar", "bad_response", "the filings list has an unexpected shape");
    const plainCik = cik.replace(/^0+/, "");
    const filings: FilingRef[] = [];
    for (let i = 0; i < recent.accessionNumber.length && filings.length < limit; i++) {
      if (forms && !forms.includes(recent.form[i])) continue;
      const folder = recent.accessionNumber[i].replace(/-/g, "");
      const folderUrl = `https://www.sec.gov/Archives/edgar/data/${plainCik}/${folder}/`;
      filings.push({
        cik: plainCik,
        accessionNumber: recent.accessionNumber[i],
        form: recent.form[i],
        filingDate: recent.filingDate[i],
        reportDate: recent.reportDate[i] || null,
        primaryDocument: recent.primaryDocument[i],
        description: recent.primaryDocDescription[i] || null,
        url: folderUrl + recent.primaryDocument[i],
        folderUrl,
      });
    }
    return filings;
  }

  /** The documents in a filing whose names look like exhibit 99 (press releases). */
  async findPressReleases(filing: FilingRef): Promise<string[]> {
    const index = await this.json<{ directory?: { item?: { name: string }[] } }>(`${filing.folderUrl}index.json`);
    return (index.directory?.item ?? [])
      .map((item) => item.name)
      .filter((name) => /ex-?99|exhibit99|pressrele/i.test(name) && /\.html?$/i.test(name))
      .map((name) => filing.folderUrl + name);
  }

  /** Reads a filing document (HTML) as plain text. */
  async readDocument(url: string): Promise<PageContent> {
    const html = await this.request(url);
    const { title, text } = htmlToText(html);
    return { url, finalUrl: url, title, ...capText(text) };
  }

  /**
   * Filings whose text contains the phrase (SEC full-text search), newest first: only their
   * main documents (no exhibits), one per filing, filed on or after `since` (YYYY-MM-DD).
   */
  async searchFilings(phrase: string, forms: string[], since: string, limit = 10): Promise<FilingHit[]> {
    const params = new URLSearchParams({ q: phrase, forms: forms.join(","), dateRange: "custom", startdt: since });
    const data = await this.json<{
      hits?: { hits?: { _id: string; _source: { ciks?: string[]; display_names?: string[]; form?: string; file_type?: string; file_date?: string } }[] };
    }>(`https://efts.sec.gov/LATEST/search-index?${params}`);
    const out: FilingHit[] = [];
    for (const hit of data.hits?.hits ?? []) {
      const s = hit._source;
      const [adsh, file] = hit._id.split(":");
      const cik = s.ciks?.[0]?.replace(/^0+/, "");
      if (!cik || !adsh || !file || !s.form || s.file_type !== s.form || out.some((o) => o.accessionNumber === adsh)) continue;
      out.push({
        cik,
        company: (s.display_names?.[0] ?? "").split(/\s{2,}\(/)[0].trim(),
        form: s.form,
        accessionNumber: adsh,
        filedOn: s.file_date ?? "",
        url: `https://www.sec.gov/Archives/edgar/data/${cik}/${adsh.replace(/-/g, "")}/${file}`,
      });
    }
    return out.sort((a, b) => b.filedOn.localeCompare(a.filedOn)).slice(0, limit);
  }

  /**
   * One section of a filing document, taken from its whole text: a 10-K is far longer than
   * a page read keeps (60,000 characters), and a section such as Competition can be anywhere.
   */
  async readSection(url: string, heading: string): Promise<PageContent | null> {
    const html = await this.request(url);
    const { title, text } = htmlToText(html);
    const section = extractSection(text, heading);
    return section ? { url, finalUrl: url, title, text: section, truncated: false } : null;
  }

  /**
   * Total revenue as the company reported it in its filings (XBRL data),
   * newest period first. Each figure carries the filing it came from.
   */
  async reportedRevenue(cik: string): Promise<ReportedFigure[]> {
    const data = await this.json<{
      facts?: Record<string, Record<string, { label?: string; units?: Record<string, RawFact[]> }>>;
    }>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${pad(cik)}.json`);
    const gaap = data.facts?.["us-gaap"] ?? {};
    const figures: ReportedFigure[] = [];
    for (const concept of REVENUE_CONCEPTS) {
      const entry = gaap[concept];
      for (const raw of entry?.units?.USD ?? []) {
        figures.push({
          concept,
          label: entry?.label ?? concept,
          value: raw.val,
          unit: "USD",
          start: raw.start ?? null,
          end: raw.end,
          form: raw.form,
          filed: raw.filed,
          accessionNumber: raw.accn,
          fiscalYear: raw.fy ?? null,
          fiscalPeriod: raw.fp ?? null,
        });
      }
    }
    if (figures.length === 0) throw new ProviderError("sec_edgar", "no_results", "no revenue figures in the company's XBRL data");
    // One figure per concept and period, from the latest filing that reported it.
    const latest = new Map<string, ReportedFigure>();
    for (const f of figures) {
      const key = `${f.concept}|${f.start}|${f.end}`;
      const seen = latest.get(key);
      if (!seen || seen.filed < f.filed) latest.set(key, f);
    }
    return [...latest.values()].sort((a, b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed));
  }
}

interface RawFact {
  start?: string;
  end: string;
  val: number;
  accn: string;
  fy?: number;
  fp?: string;
  form: string;
  filed: string;
}

/**
 * Cuts one section out of a filing's text, e.g. "Competition" from a 10-K's
 * Business section. Starts at a short line that is the heading and stops at
 * the next short heading-like line, or after `maxChars`.
 */
export function extractSection(text: string, heading: string, maxChars = 8_000): string | null {
  const lines = text.split("\n");
  const wanted = heading.trim().toLowerCase();
  const start = lines.findIndex((line) => {
    const clean = line.trim().replace(/[.:]$/, "").toLowerCase();
    return clean === wanted || clean === `our ${wanted}`;
  });
  if (start === -1) return null;
  const out: string[] = [];
  let length = 0;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    // A page break inside the section (a page number, "Table of Contents") is not its end.
    if (/^(\d{1,3}|table of contents)$/i.test(line)) continue;
    const looksLikeHeading =
      line.length > 0 && line.length <= 60 && !/[.,;:]$/.test(line) && /^[A-Z]/.test(line) && !/\d{2,}/.test(line);
    if (looksLikeHeading && length > 200) break;
    out.push(line);
    length += line.length;
    if (length >= maxChars) break;
  }
  const section = out.join("\n").trim().slice(0, maxChars);
  return section === "" ? null : section;
}
