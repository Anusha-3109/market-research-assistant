import { siteOf } from "@/backend/agent/evidence";
import type { CordisOrganisation, CordisProject } from "@/backend/sources/cordis";

/**
 * Is a company from a report the same as an organisation in an EU project?
 *
 * A wrong match would give one company another's EU funding, which breaks
 * "never guess a name". So the rules are strict, and the answer has three
 * values: "match" (shown), "unclear" (left out, listed at the approval to
 * save) and "none".
 *
 * - Names are compared without legal forms and punctuation: "Cerence Inc."
 *   and "CERENCE GMBH" are the same name; "Nuance" is only the start of
 *   "NUANCE COMMUNICATIONS UK LIMITED".
 * - A website confirms or contradicts: the same site confirms, a different one
 *   contradicts. CORDIS often lists none, and some are out of date (a company
 *   bought by another may point to the buyer's site), so a missing website
 *   decides nothing.
 * - A short, common-looking name ("Sally", "Jamie") is never matched on the
 *   name alone: too many unrelated organisations could have it.
 * - The country is shown, not required: a listed company's EU work is often
 *   done by a subsidiary in another country (Cerence Inc., US; Cerence GmbH, DE).
 */

export interface CompanyToMatch {
  name: string;
  website?: string | null;
  /** The report's country as CORDIS writes it ("DE"), when the report is about one country. */
  country?: string | null;
}

export type MatchStatus = "match" | "unclear" | "none";

export interface OrganisationMatch {
  status: MatchStatus;
  organisation: CordisOrganisation | null;
  /** Why, in plain words, for the approval to save and for tests. */
  reason: string;
}

const LEGAL_FORMS = new Set([
  "gmbh", "ag", "se", "kg", "ug", "ev", "inc", "incorporated", "ltd", "limited", "llc", "llp", "plc", "corp", "corporation",
  "co", "company", "sa", "sas", "sarl", "sl", "srl", "spa", "bv", "nv", "oy", "oyj", "ab", "as", "aps", "asa", "kft", "sp", "zoo",
  "holding", "holdings", "group", "international", "the",
]);

/** The name's words without legal forms or punctuation: "Sally AI GmbH" → ["sally", "ai"], "tl;dv" → ["tldv"]. */
export function nameWords(name: string): string[] {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\.(ai|io|com|de|nl|fr|eu|app|co|net|org)\b/g, " $1") // "Tucan.ai" → "tucan ai", like "TUCAN AI GMBH"
    .replace(/([a-z0-9])[.;:/'’]+(?=[a-z0-9])/g, "$1") // tl;dv → tldv, S.A. → sa, A/S → as
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !LEGAL_FORMS.has(w));
}

/**
 * The name to search CORDIS with: without legal forms ("Cerence Inc." → "Cerence"),
 * so "CERENCE GMBH" is found too. Null when too little is left to search for.
 */
export function searchName(name: string): string | null {
  const words = nameWords(name);
  const text = words.join(" ");
  return text.replace(/\s/g, "").length >= 3 ? text : null;
}

/** A name distinctive enough to match on its own: more than one word, or one word of 7+ letters ("Cerence", not "Sally"). */
export function distinctive(words: string[]): boolean {
  const letters = words.join("").length;
  return (words.length >= 2 && letters >= 8) || (words.length === 1 && letters >= 7);
}

function sameSite(a: string | null | undefined, b: string | null | undefined): boolean | null {
  if (!a || !b) return null;
  try {
    const one = siteOf(a.startsWith("http") ? a : `https://${a}`);
    const two = siteOf(b.startsWith("http") ? b : `https://${b}`);
    return one === two;
  } catch {
    return null;
  }
}

/** How the company's name relates to the organisation's: the same, the start of it, or not. */
function nameRelation(company: string[], organisation: string[]): "same" | "prefix" | "different" {
  if (!company.length || !organisation.length) return "different";
  if (company.join(" ") === organisation.join(" ")) return "same";
  // "Sally AI" and "SALLY": the same when the only difference is a trailing "ai".
  const core = (w: string[]) => (w.length > 1 && w[w.length - 1] === "ai" ? w.slice(0, -1) : w);
  if (core(company).join(" ") === core(organisation).join(" ")) return "same";
  if (company.length < organisation.length && company.every((w, i) => organisation[i] === w)) return "prefix";
  return "different";
}

/** The decision for one organisation. */
export function matchOrganisation(company: CompanyToMatch, organisation: CordisOrganisation): OrganisationMatch {
  const mine = nameWords(company.name);
  // The legal name and the short name ("BMW GROUP" for BAYERISCHE MOTOREN WERKE AG) both count; the closer one decides.
  const relations = [organisation.legalName, organisation.shortName]
    .filter((n): n is string => Boolean(n))
    .map((n) => nameRelation(mine, nameWords(n)));
  const relation = relations.includes("same") ? "same" : relations.includes("prefix") ? "prefix" : "different";
  const site = sameSite(company.website, organisation.website);
  const label = `${organisation.legalName}${organisation.country ? ` (${organisation.country})` : ""}`;

  if (relation === "different") {
    return { status: "none", organisation: null, reason: `${label} is another name.` };
  }
  if (site === false) {
    return { status: "unclear", organisation, reason: `${label} has a similar name but another website (${organisation.website}).` };
  }
  if (site === true) {
    return {
      status: "match",
      organisation,
      reason: relation === "same" ? `${label}: the same name and the same website.` : `${label}: its name starts with the company's name, and it has the same website.`,
    };
  }
  // No website to compare: the name alone must be the same and distinctive.
  if (relation === "same" && distinctive(mine)) {
    return { status: "match", organisation, reason: `${label}: the same name.` };
  }
  // A short name ("BMW") is confirmed by the country: the same name in the report's own country.
  if (relation === "same" && company.country && organisation.country === company.country) {
    return { status: "match", organisation, reason: `${label}: the same name, in the report's country (${company.country}).` };
  }
  return {
    status: "unclear",
    organisation,
    reason:
      relation === "prefix"
        ? `${label} only starts with the company's name, and no website confirms it.`
        : `${label} has the same short name, which other organisations could share, and no website confirms it.`,
  };
}

/** The company's organisation in a project: a match if there is one, else the clearest "unclear" one, else none. */
export function findInProject(company: CompanyToMatch, project: CordisProject): OrganisationMatch {
  const results = project.organisations.map((o) => matchOrganisation(company, o));
  return (
    results.find((r) => r.status === "match") ??
    results.find((r) => r.status === "unclear") ?? { status: "none", organisation: null, reason: `${company.name} is not among the project's organisations.` }
  );
}
