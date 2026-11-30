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

export function countryTld(country: string): string | null {
  return TLD[country.trim().toLowerCase()] ?? null;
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
