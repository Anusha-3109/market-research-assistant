import { safeFetch, type FetchImpl } from "@/backend/net/safe-fetch";
import { failureFromStatus, ProviderError } from "@/backend/sources/types";

/**
 * CORDIS, the European Commission's free database of EU-funded research
 * projects (Horizon Europe, Horizon 2020 and earlier). No key is needed; its
 * search answers in JSON with format=json. Requests are spaced out (one at a
 * time, 200 ms apart) to be a polite client.
 *
 * Search by organisation (the legal name of a project's participant) is
 * precise. Search by topic matches words anywhere in a project's text
 * ("transcription" also finds gene transcription), so topic results are only
 * candidates: the workflow must confirm each one from the project's own text.
 *
 * Text from CORDIS is data from outside, like a web page: it never becomes
 * instructions to the model (see untrusted.ts).
 */

const BASE = "https://cordis.europa.eu";
/** A project's objective is cut to this length; it is what a quote can come from. */
const MAX_OBJECTIVE = 4000;

export interface CordisOrganisation {
  /** CORDIS's id for the organisation. */
  id: string;
  legalName: string;
  shortName: string | null;
  /** Two-letter code as CORDIS gives it (UK for the United Kingdom, EL for Greece). */
  country: string | null;
  city: string | null;
  website: string | null;
  vatNumber: string | null;
  /** In this project. */
  role: "coordinator" | "participant" | "other";
  /** EU money this organisation received in this project, in euros. */
  euContribution: number | null;
  sme: boolean | null;
}

export interface CordisProject {
  id: string;
  acronym: string;
  title: string;
  /** The project's own description, cut to MAX_OBJECTIVE characters. */
  objective: string;
  startDate: string | null;
  endDate: string | null;
  /** SIGNED (running), CLOSED or TERMINATED, as CORDIS says. */
  status: string | null;
  totalCost: number | null;
  /** The EU's contribution to the whole project, in euros. */
  euContribution: number | null;
  /** The project's page on CORDIS: the source to cite. */
  url: string;
  /** Only in a project read by its id (project()); empty in search results. */
  organisations: CordisOrganisation[];
}

export interface CordisClientOptions {
  fetchImpl?: FetchImpl;
  minIntervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const num = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};
/** CORDIS sends some text with HTML codes ("BANG &amp; OLUFSEN AS"): decoded to plain text. */
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " " };
export function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d{1,6});/g, (m, n: string) => (Number(n) > 0 && Number(n) < 0x110000 ? String.fromCodePoint(Number(n)) : m))
    .replace(/&([a-z]+|#39);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m);
}
const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? decodeEntities(value.trim()) : null);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value ? [value] : []);

/** A word or name as a CORDIS query term: quotes and wildcards removed, so text cannot change the query. */
export function queryTerm(text: string): string {
  return text.replace(/['"*?\\=()]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * The query for projects whose participants include an organisation with this
 * name: a legal name starting with it (also "Name GmbH", "Name Ltd"), or a short
 * name with it ("BMW", whose legal name is "BAYERISCHE MOTOREN WERKE AG").
 */
export function organisationQuery(name: string): string {
  const term = queryTerm(name);
  return `contenttype='project' AND (relations/associations/organization/legalName='${term}*' OR relations/associations/organization/shortName='${term}')`;
}

/** The query for projects whose text contains every term (each may be a phrase). */
export function topicQuery(terms: string[]): string {
  const parts = terms.map(queryTerm).filter((t) => t.length >= 2);
  if (!parts.length) throw new ProviderError("cordis", "no_results", "No search words were given.");
  return [`contenttype='project'`, ...parts.map((t) => `'${t}'`)].join(" AND ");
}

function toOrganisation(raw: Record<string, unknown>): CordisOrganisation {
  const address = (raw.address ?? {}) as Record<string, unknown>;
  const attributes = (raw.attributes ?? {}) as Record<string, unknown>;
  const type = str(attributes.type);
  return {
    id: String(raw.id ?? ""),
    legalName: str(raw.legalName) ?? str(raw.title) ?? "",
    shortName: str(raw.shortName),
    country: str(address.country),
    city: str(address.city),
    website: str(address.url),
    vatNumber: str(raw.vatNumber),
    role: type === "coordinator" ? "coordinator" : type === "participant" ? "participant" : "other",
    euContribution: num(attributes.ecContribution),
    sme: attributes.sme === "true" ? true : attributes.sme === "false" ? false : null,
  };
}

/** A project from CORDIS's JSON (a search hit's "source", or a project read by its id). */
export function toProject(raw: Record<string, unknown>): CordisProject {
  const id = String(raw.id ?? "");
  const associations = list((raw.relations as Record<string, unknown> | undefined)?.associations) as Record<string, unknown>[];
  return {
    id,
    acronym: str(raw.acronym) ?? id,
    title: str(raw.title) ?? "",
    objective: (str(raw.objective) ?? str(raw.teaser) ?? "").slice(0, MAX_OBJECTIVE),
    startDate: str(raw.startDate),
    endDate: str(raw.endDate),
    status: str(raw.status),
    totalCost: num(raw.totalCost),
    euContribution: num(raw.ecMaxContribution),
    url: `${BASE}/project/id/${encodeURIComponent(id)}`,
    organisations: associations.filter((a) => a.contenttype === "organization").map(toOrganisation).filter((o) => o.legalName),
  };
}

export class CordisClient {
  private lastRequest = Number.NEGATIVE_INFINITY;
  private queue: Promise<void> = Promise.resolve();
  private readonly minInterval: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: CordisClientOptions = {}) {
    this.minInterval = options.minIntervalMs ?? 200;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** One request at a time, spaced out. */
  private async json(url: string): Promise<unknown> {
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
        { headers: { "User-Agent": "Markavi (market research)", Accept: "application/json" }, timeoutMs: 20_000, maxBytes: 5 * 1024 * 1024 },
        this.options.fetchImpl,
      );
    } catch (error) {
      throw new ProviderError("cordis", "unavailable", error instanceof Error ? error.message : "request failed");
    }
    if (response.status >= 400) {
      throw new ProviderError("cordis", response.status === 404 ? "not_found" : failureFromStatus(response.status), `HTTP ${response.status}`);
    }
    try {
      return JSON.parse(response.text);
    } catch {
      throw new ProviderError("cordis", "bad_response", "The answer was not JSON.");
    }
  }

  private async search(query: string, limit: number): Promise<CordisProject[]> {
    const url = `${BASE}/search?q=${encodeURIComponent(query)}&p=1&num=${Math.min(Math.max(limit, 1), 20)}&srt=Relevance:decreasing&format=json`;
    const body = (await this.json(url)) as { content?: { hits?: unknown } };
    if (!body?.content) throw new ProviderError("cordis", "bad_response", "The search answer has no results part.");
    return list(body.content.hits)
      .map((h) => (h as { source?: Record<string, unknown> }).source)
      .filter((s): s is Record<string, unknown> => Boolean(s) && s!.contenttype === "project")
      .map(toProject);
  }

  /** Projects an organisation took part in, by its legal name (newest first is not guaranteed; CORDIS ranks them). */
  async projectsOfOrganisation(legalName: string, limit = 10): Promise<CordisProject[]> {
    if (queryTerm(legalName).length < 3) throw new ProviderError("cordis", "no_results", "The name is too short to search for.");
    return this.search(organisationQuery(legalName), limit);
  }

  /** Projects whose text has every term: candidates only (see the note at the top). */
  async projectsAbout(terms: string[], limit = 10): Promise<CordisProject[]> {
    return this.search(topicQuery(terms), limit);
  }

  /** One project with its organisations and what each received. */
  async project(id: string): Promise<CordisProject> {
    if (!/^\d{1,10}$/.test(id)) throw new ProviderError("cordis", "no_results", `"${id}" is not a CORDIS project id.`);
    const body = (await this.json(`${BASE}/project/id/${id}/en?format=json`)) as Record<string, unknown>;
    if (body?.contenttype !== "project") throw new ProviderError("cordis", "bad_response", "The answer is not a project.");
    return toProject(body);
  }
}
