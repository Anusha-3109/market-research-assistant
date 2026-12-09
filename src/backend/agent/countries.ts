/**
 * Country web-address endings, so the workflow can prefer a company's site
 * for the country being researched (protokolla.de over protokolla.com).
 * Countries not listed, or where companies mostly use .com (United States),
 * have no ending and the search result order decides.
 */
const TLD: Record<string, string> = {
  germany: "de",
  deutschland: "de",
  austria: "at",
  österreich: "at",
  switzerland: "ch",
  schweiz: "ch",
  france: "fr",
  netherlands: "nl",
  "the netherlands": "nl",
  belgium: "be",
  luxembourg: "lu",
  spain: "es",
  portugal: "pt",
  italy: "it",
  "united kingdom": "co.uk",
  uk: "co.uk",
  "great britain": "co.uk",
  england: "co.uk",
  ireland: "ie",
  poland: "pl",
  "czech republic": "cz",
  czechia: "cz",
  sweden: "se",
  denmark: "dk",
  norway: "no",
  finland: "fi",
  canada: "ca",
  australia: "com.au",
  "new zealand": "co.nz",
  india: "in",
  japan: "jp",
  "south korea": "kr",
  brazil: "com.br",
  mexico: "com.mx",
  "south africa": "co.za",
  singapore: "sg",
  "united arab emirates": "ae",
  uae: "ae",
};

/** Country names the app knows, in English, used as the canonical spelling. */
const COUNTRIES = [
  "Argentina", "Australia", "Austria", "Belgium", "Brazil", "Bulgaria", "Canada", "Chile", "China", "Colombia", "Croatia",
  "Czech Republic", "Denmark", "Egypt", "Estonia", "Finland", "France", "Germany", "Greece", "Hong Kong", "Hungary",
  "India", "Indonesia", "Ireland", "Israel", "Italy", "Japan", "Kenya", "Latvia", "Lithuania", "Luxembourg", "Malaysia",
  "Mexico", "Morocco", "Netherlands", "New Zealand", "Nigeria", "Norway", "Pakistan", "Peru", "Philippines", "Poland",
  "Portugal", "Romania", "Saudi Arabia", "Serbia", "Singapore", "Slovakia", "Slovenia", "South Africa", "South Korea",
  "Spain", "Sweden", "Switzerland", "Taiwan", "Thailand", "Turkey", "Ukraine", "United Arab Emirates", "United Kingdom",
  "United States", "Vietnam",
];

/** Other ways people write a country: local names, short forms. */
const ALIASES: Record<string, string> = {
  deutschland: "Germany",
  österreich: "Austria",
  osterreich: "Austria",
  schweiz: "Switzerland",
  suisse: "Switzerland",
  nederland: "Netherlands",
  "the netherlands": "Netherlands",
  holland: "Netherlands",
  españa: "Spain",
  espana: "Spain",
  italia: "Italy",
  "great britain": "United Kingdom",
  britain: "United Kingdom",
  england: "United Kingdom",
  uk: "United Kingdom",
  usa: "United States",
  us: "United States",
  "united states of america": "United States",
  america: "United States",
  uae: "United Arab Emirates",
  czechia: "Czech Republic",
  "republic of korea": "South Korea",
  korea: "South Korea",
  türkiye: "Turkey",
  turkiye: "Turkey",
  polska: "Poland",
  sverige: "Sweden",
  danmark: "Denmark",
  norge: "Norway",
  suomi: "Finland",
};

/** The English name of a country as the user typed it ("Deutschland" → "Germany"), or null if unknown. */
export function canonicalCountry(text: string): string | null {
  const key = text.trim().toLowerCase().replace(/\s+/g, " ");
  return COUNTRIES.find((c) => c.toLowerCase() === key) ?? ALIASES[key] ?? null;
}

export function countryTld(country: string): string | null {
  return TLD[country.trim().toLowerCase()] ?? null;
}

/** The two-letter country code ("DE", "GB") for search services that rank results by country, or null if unknown. */
export function countryCode(country: string): string | null {
  const tld = countryTld(country);
  if (!tld) return null;
  const code = tld === "co.uk" ? "gb" : tld.split(".").pop()!;
  return /^[a-z]{2}$/.test(code) ? code.toUpperCase() : null;
}

/** True when the address ends in the country's domain ending, e.g. "protokolla.de" for Germany. */
export function onCountryDomain(url: string, country: string): boolean {
  const tld = countryTld(country);
  if (!tld) return false;
  try {
    return new URL(url).hostname.toLowerCase().endsWith(`.${tld}`);
  } catch {
    return false;
  }
}

/** The currency prices are shown in for a country's customers, by its web-address ending. */
const CURRENCY: Record<string, string> = {
  de: "EUR", at: "EUR", fr: "EUR", nl: "EUR", be: "EUR", lu: "EUR", es: "EUR", pt: "EUR", it: "EUR", ie: "EUR", fi: "EUR",
  ch: "CHF", "co.uk": "GBP", pl: "PLN", cz: "CZK", se: "SEK", dk: "DKK", no: "NOK", ca: "CAD", "com.au": "AUD",
  "co.nz": "NZD", in: "INR", jp: "JPY", kr: "KRW", "com.br": "BRL",
};

/** The country's own currency (ISO code), or null when not known. The United States: USD. */
export function countryCurrency(country: string): string | null {
  if (/^(united states|usa|us|united states of america)$/i.test(country.trim())) return "USD";
  const tld = countryTld(country);
  return tld ? (CURRENCY[tld] ?? null) : null;
}

/** A country's name in a language ("Germany", "fr-FR" → "Allemagne"), from its web-address ending; unchanged when it has none. */
export function countryNameIn(country: string, locale: string): string {
  const code = countryTld(country)?.split(".").pop();
  if (!code) return country;
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code === "uk" ? "GB" : code.toUpperCase()) ?? country;
  } catch {
    return country;
  }
}

/** The country's two-letter code as CORDIS writes it (DE, NL; UK for the United Kingdom, EL for Greece), or null. */
export function cordisCountryCode(country: string): string | null {
  const name = country.trim().toLowerCase();
  if (name === "greece") return "EL";
  const tld = countryTld(country);
  if (!tld) return null;
  if (tld === "co.uk") return "UK";
  return tld.split(".").at(-1)!.toUpperCase();
}
