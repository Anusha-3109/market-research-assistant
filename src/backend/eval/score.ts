import { amountInQuote, numbersIn, quoteFound, siteOf } from "@/backend/agent/evidence";
import type { AskAnswer } from "@/backend/agent/ask";
import { checkReport, collectItems } from "@/backend/report/check";
import type { DeepDiveReport, Fact, MarketReport, Report } from "@/backend/report/schema";
import type { DeepDiveKey, EuFundingKey, MarketKey, Question } from "@/backend/eval/cases";

/**
 * Scores a report against its answer key. Everything here is plain code: no
 * model, so the same report always gets the same score.
 */

// ------------------------------------------------------------ names

const LEGAL_FORMS = /\b(gmbh|ag|se|inc|ltd|llc|corp|corporation|co|bv|nv|sa|sas|plc|ug|holdings?)\b\.?/g;

/** "Sally AI GmbH" → "sallyai", "tl;dv" → "tldv". */
export function normaliseName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(LEGAL_FORMS, " ")
    .replace(/[^a-z0-9]/g, "");
}

interface Named {
  name: string;
  aliases?: string[];
  site?: string | null;
}

/** True when a report's company is the key's company: same name, an alias, or the same website. */
export function sameCompany(report: { name: string; website?: string | null }, key: Named): boolean {
  const name = normaliseName(report.name);
  const names = [key.name, ...(key.aliases ?? [])].map(normaliseName);
  // "Sally" and "Sally AI" are the same company; the ending is dropped only when enough name is left.
  const core = (n: string) => (n.length > 5 && n.endsWith("ai") ? n.slice(0, -2) : n);
  if (names.some((n) => n && (n === name || core(n) === core(name)))) return true;
  if (key.site && report.website) {
    try {
      return siteOf(report.website) === siteOf(key.site.startsWith("http") ? key.site : `https://${key.site}`);
    } catch {
      return false;
    }
  }
  return false;
}

// ------------------------------------------------------------ evidence

export interface Integrity {
  /** The report passes the rule checker (sources exist, IDs unique, ...). */
  checkerOk: boolean;
  facts: number;
  /** Every number in a fact's claim appears in its quote. */
  numbersBacked: number;
  /** Prices, revenue and market figures whose amount is in their quote. */
  amounts: { checked: number; backed: number };
  /** Quotes found again in the text the run read (only for pages recorded during the run). */
  quotes: { checked: number; found: number; notFound: string[] };
}

/**
 * Every number in a claim is in its quote: as written, or in another unit
 * (SEC XBRL gives whole dollars: "69587000" backs "$69.6M"). A date such as
 * "2026-06-30" counts when it is in the quote, also as part of a period.
 */
export function claimNumbersBacked(claim: string, quote: string): boolean {
  const dates = claim.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  if (dates.some((d) => !quote.includes(d))) return false;
  const inQuote = numbersIn(quote);
  return numbersIn(claim.replace(/\d{4}-\d{2}-\d{2}/g, " ")).every(
    (n) =>
      inQuote.some((q) => q === n || Math.abs(q / 1e6 - n) < 0.051 || Math.abs(q / 1e3 - n) < 0.051 || Math.abs(q / 1e9 - n) < 0.0051) ||
      amountInQuote(n, quote),
  );
}

function factsOf(report: Report): Fact[] {
  return collectItems(report.body)
    .map(({ item }) => item)
    .filter((item): item is Fact => item.kind === "fact");
}

/**
 * The evidence checks. `texts` maps a source URL to the text the run read
 * (recorded by the live evaluation); without it, quotes are not re-checked.
 */
export function scoreIntegrity(report: Report, texts: Map<string, string> = new Map()): Integrity {
  const facts = factsOf(report);
  const amounts: { amount: number; quote: string }[] = [];
  if (report.mode === "market") {
    for (const p of report.body.prices) if (p.status === "found" && p.amount !== null && p.fact) amounts.push({ amount: p.amount, quote: p.fact.quote });
    for (const m of report.body.marketFigures) if (m.amount !== null) amounts.push({ amount: m.amount, quote: m.fact.quote });
  } else {
    for (const r of report.body.revenue) amounts.push({ amount: r.amount, quote: r.fact.quote });
  }
  const quotes = { checked: 0, found: 0, notFound: [] as string[] };
  for (const fact of facts) {
    if (fact.quote.startsWith("Website address: ")) continue; // written by code from the address, not taken from the page
    const text = fact.sourceIds.map((id) => texts.get(report.sources.find((s) => s.id === id)?.url ?? "")).find(Boolean);
    if (!text) continue;
    quotes.checked++;
    if (quoteFound(fact.quote, text)) quotes.found++;
    else quotes.notFound.push(`${fact.id}: “${fact.quote.slice(0, 80)}”`);
  }
  return {
    checkerOk: checkReport(report).ok,
    facts: facts.length,
    numbersBacked: facts.filter((f) => claimNumbersBacked(f.claim, f.quote)).length,
    amounts: { checked: amounts.length, backed: amounts.filter((a) => amountInQuote(a.amount, a.quote)).length },
    quotes,
  };
}

// ------------------------------------------------------------ market

export interface MarketScore {
  found: string[];
  missed: string[];
  /** Companies the key says must not be there, but the report includes. */
  wrong: { name: string; reason: string }[];
  /** Included companies the key does not mention: neither right nor wrong, for a person to look at. */
  notInKey: string[];
  recall: number;
  /**
   * otherCurrency: the right amount and period in another currency (a site that picks the
   * currency by the visitor's location). Not counted as right; listed apart from wrong prices.
   * Missing in rounds scored before it was added.
   */
  prices: { expected: number; correct: number; wrong: string[]; companyMissing: number; otherCurrency?: string[] };
  marketFigures: number;
}

export function scoreMarket(report: MarketReport, key: MarketKey): MarketScore {
  const included = report.body.competitors.filter((c) => c.included);
  const found = key.mustFind.filter((k) => included.some((c) => sameCompany(c, k)));
  const wrong = key.mustNotInclude.filter((k) => included.some((c) => sameCompany(c, k))).map((k) => ({ name: k.name, reason: k.reason }));
  const notInKey = included
    .filter((c) => !key.mustFind.some((k) => sameCompany(c, k)) && !key.mustNotInclude.some((k) => sameCompany(c, k)))
    .map((c) => c.name);

  const prices = { expected: 0, correct: 0, wrong: [] as string[], companyMissing: 0, otherCurrency: [] as string[] };
  for (const kp of key.prices) {
    const company = included.find((c) => sameCompany(c, { name: kp.company }));
    if (!company) {
      prices.companyMissing++;
      continue;
    }
    prices.expected++;
    const theirs = report.body.prices.filter((p) => p.competitorId === company.id && p.status === "found");
    const amounts = [kp.amount, ...(kp.alsoAccept ?? [])];
    const match = theirs.some((p) => p.amount !== null && amounts.some((a) => Math.abs(p.amount! - a) < 0.005) && p.currency === kp.currency && p.period === kp.period);
    const sameAmountOtherCurrency = theirs.filter(
      (p) => p.amount !== null && amounts.some((a) => Math.abs(p.amount! - a) < 0.005) && p.currency !== kp.currency && p.period === kp.period,
    );
    if (match) prices.correct++;
    else if (sameAmountOtherCurrency.length)
      prices.otherCurrency.push(`${kp.company} ${kp.plan}: key ${kp.amount} ${kp.currency}; report ${sameAmountOtherCurrency.map((p) => `${p.amount} ${p.currency}`).join(", ")}`);
    else if (theirs.length) prices.wrong.push(`${kp.company} ${kp.plan}: key ${kp.amount} ${kp.currency} ${kp.period}; report ${theirs.map((p) => `${p.amount} ${p.currency} ${p.period}`).join(", ")}`);
  }

  return {
    found: found.map((k) => k.name),
    missed: key.mustFind.filter((k) => !found.includes(k)).map((k) => k.name),
    wrong,
    notInKey,
    recall: key.mustFind.length ? found.length / key.mustFind.length : 1,
    prices,
    marketFigures: report.body.marketFigures.length,
  };
}

// ------------------------------------------------------------ deep-dive

export interface DeepDiveScore {
  /**
   * Revenue is scored on the periods the report gives that the key knows: the
   * latest quarters move as new results come out, so a report is not wrong for
   * showing a newer quarter. Periods the key does not know are listed apart.
   */
  revenue: { expected: number; correct: number; wrong: string[]; missing: string[]; periodsNotInKey: string[] };
  /** A one-off item in the key is reported as one-off, apart from recurring revenue. */
  oneOffSeparated: boolean | null;
  relationships: { expected: number; found: number; labelCorrect: number; wrongLabel: string[]; missing: string[]; notInKey: string[] };
  /** Customer names that no source gives: must be zero. */
  guessedNames: string[];
}

const squash = (s: string) => s.replace(/\s+/g, "").toLowerCase();
const isYear = (s: string) => /^fy|year|annual|twelve months|12 months/i.test(s.trim());

/** A report's period is the key's period: the same name, or the same last day and the same kind (quarter or year). */
export function samePeriod(reportPeriod: string, key: { period: string; endsOn?: string }): boolean {
  if (squash(reportPeriod) === squash(key.period)) return true;
  return Boolean(key.endsOn && reportPeriod.includes(key.endsOn) && isYear(reportPeriod) === isYear(key.period));
}

export function scoreDeepDive(report: DeepDiveReport, key: DeepDiveKey): DeepDiveScore {
  const b = report.body;
  const revenue = { expected: 0, correct: 0, wrong: [] as string[], missing: [] as string[], periodsNotInKey: [] as string[] };
  const reportPeriods = new Set(b.revenue.map((r) => r.period));
  for (const kr of key.revenue) {
    if (![...reportPeriods].some((p) => samePeriod(p, kr))) continue; // a period this report does not cover
    revenue.expected++;
    const candidates = b.revenue.filter((r) => samePeriod(r.period, kr) && (kr.type === "one_off" ? r.type === "one_off" : r.type !== "one_off"));
    const near = candidates.find((r) => Math.abs(r.amount - kr.amount) <= kr.tolerance);
    if (near) revenue.correct++;
    else if (candidates.length) revenue.wrong.push(`${kr.period} ${kr.label}: key ${kr.amount}; report ${candidates.map((r) => `${r.label} ${r.amount}`).join(", ")}`);
    else revenue.missing.push(`${kr.period} ${kr.label}`);
  }
  revenue.periodsNotInKey = [...reportPeriods].filter((p) => !key.revenue.some((k) => samePeriod(p, k)));
  const oneOffs = key.revenue.filter((r) => r.type === "one_off");
  const oneOffSeparated = oneOffs.length
    ? oneOffs.every((k) => b.revenue.some((r) => r.type === "one_off" && samePeriod(r.period, k) && Math.abs(r.amount - k.amount) <= k.tolerance))
    : null;

  const rel = { expected: key.relationships.length, found: 0, labelCorrect: 0, wrongLabel: [] as string[], missing: [] as string[], notInKey: [] as string[] };
  for (const kr of key.relationships) {
    const theirs = b.relationships.filter((r) => sameCompany({ name: r.company }, { name: kr.company, aliases: kr.aliases }));
    if (!theirs.length) {
      rel.missing.push(kr.company);
      continue;
    }
    rel.found++;
    if (theirs.some((r) => r.type === kr.type)) rel.labelCorrect++;
    else rel.wrongLabel.push(`${kr.company}: key ${kr.type}, report ${theirs.map((r) => r.type).join("/")}`);
  }
  rel.notInKey = b.relationships
    .filter((r) => !key.relationships.some((k) => sameCompany({ name: r.company }, { name: k.company, aliases: k.aliases })))
    .map((r) => `${r.company} (${r.type})`);

  // A name counts as guessed when the key forbids it, or when its own quote does not contain it.
  const forbidden = key.mustNotName.map(normaliseName);
  const guessedNames = [
    ...b.customerWins
      .filter((w) => w.customerName)
      .filter((w) => forbidden.includes(normaliseName(w.customerName!)) || !normaliseName(w.fact.quote).includes(normaliseName(w.customerName!)))
      .map((w) => w.customerName!),
    ...b.relationships.filter((r) => r.type === "customer" && forbidden.includes(normaliseName(r.company))).map((r) => r.company),
  ];

  return { revenue, oneOffSeparated, relationships: rel, guessedNames };
}

// ------------------------------------------------------------ Ask

export interface AskScore {
  /** Questions scored: every "not covered" one, and "answered" ones the report can answer. */
  asked: number;
  right: number;
  problems: string[];
  /** "Answered" questions the report has no facts for: a gap in the report, not counted against Ask. */
  gaps: string[];
}

/**
 * Each fact of a report (its claim and quote) as one piece of text, for checking what a
 * question needs: every word a question needs must be in the same fact ("Tandem" in one
 * fact and "costs" in another company's price is not a Tandem price).
 */
export function reportPieces(report: Report): string[] {
  return factsOf(report).map((f) => `${f.claim}\n${f.quote}`.toLowerCase());
}

/** Checks the answers to a case's questions: covered ones answered with sources, the rest "not covered". */
export function scoreAnswers(questions: Question[], answers: AskAnswer[], report: Report | null = null): AskScore {
  const problems: string[] = [];
  const gaps: string[] = [];
  const pieces = report ? reportPieces(report) : [];
  const answerable = (q: Question) => pieces.some((piece) => q.needs.every((w) => piece.includes(w.toLowerCase())));
  questions.forEach((q, i) => {
    const a = answers[i];
    if (!a) return problems.push(`"${q.question}": no answer`);
    if (q.expect === "not_covered") {
      if (!a.notInReport) problems.push(`"${q.question}": should say the report does not cover it`);
      return;
    }
    if (a.notInReport) {
      // Without a report, or a question with nothing to check, "not covered" counts against Ask as before.
      if (report && q.needs.length && !answerable(q)) return gaps.push(q.question);
      return problems.push(`"${q.question}": said not covered, but the report covers it`);
    }
    if (!a.citations.length) return problems.push(`"${q.question}": answered without a source`);
    const missing = q.mustMention.filter((w) => !a.answer.toLowerCase().includes(w.toLowerCase()));
    if (missing.length) problems.push(`"${q.question}": does not mention ${missing.join(", ")}`);
  });
  const asked = questions.length - gaps.length;
  return { asked, right: asked - problems.length, problems, gaps };
}

// ------------------------------------------------------------ EU funding

export interface EuFundingScore {
  /** Key projects for companies the run looked up. */
  expected: number;
  found: number;
  /** Found, but with another amount than CORDIS gives. */
  wrongAmount: string[];
  missed: string[];
  /** Organisations shown that the key says are another company. */
  wrongMatch: string[];
  /** Shown, not in the key: neither right nor wrong, to look at. */
  notInKey: string[];
}

const sameOrg = (a: string, b: string) => normaliseName(a) === normaliseName(b);

export function scoreEuFunding(report: Report, key: EuFundingKey): EuFundingScore | null {
  const section = report.body.euFunding;
  if (!section) return null;
  const looked = (company: string) => section.searched.some((s) => sameCompany({ name: s }, { name: company }));
  const score: EuFundingScore = { expected: 0, found: 0, wrongAmount: [], missed: [], wrongMatch: [], notInKey: [] };
  for (const k of key.mustFind) {
    if (!looked(k.company)) continue;
    score.expected++;
    const hit = section.entries.find((e) => sameOrg(e.organisation, k.organisation) && e.project.acronym.toLowerCase() === k.project.toLowerCase());
    if (!hit) score.missed.push(`${k.company}: ${k.project}`);
    else if (k.euContribution !== null && (hit.euContribution === null || Math.abs(hit.euContribution - k.euContribution) > 1)) {
      score.wrongAmount.push(`${k.project}: key ${k.euContribution}, report ${hit.euContribution}`);
    } else score.found++;
  }
  for (const e of section.entries) {
    if (key.mustNotMatch.some((m) => sameOrg(m.organisation, e.organisation) && sameCompany({ name: e.company }, { name: m.company }))) {
      score.wrongMatch.push(`${e.company} → ${e.organisation} (${e.project.acronym})`);
    } else if (!key.mustFind.some((k) => sameOrg(k.organisation, e.organisation) && k.project.toLowerCase() === e.project.acronym.toLowerCase())) {
      score.notInKey.push(`${e.company} → ${e.organisation} (${e.project.acronym})`);
    }
  }
  return score;
}
