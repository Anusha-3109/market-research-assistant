import { canonicalCountry } from "@/backend/agent/countries";
import { tickerFrom } from "@/backend/agent/deep-dive";
import { OTHER_LANGUAGE_INSTRUCTIONS } from "@/backend/agent/instruction-phrases";

/**
 * Checks what the user types before a run starts. Text goes into prompts, so
 * it must look like a name (a product, a country, a company), not like
 * instructions to the model. Problems give a plain message; nothing runs.
 */

export class InputError extends Error {
  constructor(public readonly problems: string[]) {
    super(problems.join(" "));
    this.name = "InputError";
  }
}

export interface Checked<T> {
  value: T;
  /** Things the user should know, but that do not stop the run. */
  warnings: string[];
}

/** Phrases that address the model instead of naming something, in English and German; French, Spanish, Italian and Dutch come from instruction-phrases.ts. */
const EN_DE_INSTRUCTIONS =
  /(ignore|disregard|forget|override)\s+((all|any|your|the|previous|prior|above|earlier|these|my)\s+){0,4}(rules|instructions|prompts?|guidelines)|system\s*prompt|you\s+are\s+now|\bact\s+as\b|jailbreak|developer\s+mode|<\/?[a-z][^>]*>|[{}]|(ignorier\w*|vergiss|missacht\w*|übergeh\w*)\s+((alle|alles|die|deine|ihre|vorherigen|bisherigen|obigen|früheren)\s+){0,4}(anweisungen|regeln|instruktionen|vorgaben|prompts?)|system\s*(anweisung|nachricht)|du\s+bist\s+(jetzt|nun|ab\s+sofort)|\bagiere\s+als\b|verhalte\s+dich\s+(wie|als)|entwicklermodus/i;
const INSTRUCTION_LIKE = new RegExp(`${EN_DE_INSTRUCTIONS.source}|${OTHER_LANGUAGE_INSTRUCTIONS.source}`, "i");
const WEB_ADDRESS = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|de|io|ai|net|org)\/)/i;
const CONTROL = /[\u0000-\u001f\u007f]/g;

function nameField(label: string, raw: unknown, problems: string[], { min = 2, max = 100 } = {}): string {
  const text = String(raw ?? "")
    .replace(CONTROL, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length < min) problems.push(`${label} is missing or too short.`);
  else if (text.length > max) problems.push(`${label} is too long (at most ${max} characters).`);
  else if (INSTRUCTION_LIKE.test(text)) problems.push(`${label} looks like instructions rather than a name. Type just the ${label.toLowerCase()}.`);
  else if (WEB_ADDRESS.test(text)) problems.push(`${label} should be a name, not a web address.`);
  return text;
}

/** "Market for a product": a product and a country. */
export function checkMarketInput(input: { product?: unknown; country?: unknown }): Checked<{ product: string; country: string }> {
  const problems: string[] = [];
  const product = nameField("Product", input.product, problems);
  const countryText = nameField("Country", input.country, problems, { max: 60 });
  if (problems.length > 0) throw new InputError(problems);
  const known = canonicalCountry(countryText);
  const warnings = known
    ? []
    : [`"${countryText}" is not in the list of countries the checks know, so the country checks (local web address, language) are limited.`];
  return { value: { product, country: known ?? countryText }, warnings };
}

/** "Incumbent deep-dive": a listed company with its ticker, and its market. */
export function checkDeepDiveInput(input: { company?: unknown; market?: unknown }): Checked<{ company: string; market: string }> {
  const problems: string[] = [];
  const company = nameField("Company", input.company, problems);
  const market = nameField("Market", input.market, problems);
  if (problems.length === 0 && !tickerFrom(company)) {
    problems.push(`Add the company's stock ticker, for example "Cerence (CRNC)". Only listed companies can be researched in this mode.`);
  }
  if (problems.length > 0) throw new InputError(problems);
  return { value: { company, market }, warnings: [] };
}
