import { describe, expect, it } from "vitest";
import { offersInHtml, offersText, pageOffers } from "@/backend/sources/free";
import { recordedFetch } from "@/backend/sources/test-helpers";

const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

/** A pricing page as tldv.io/de/pricing sends it: no plan cards in the HTML, the prices only in JSON-LD. */
const PRICING_PAGE = `<!DOCTYPE html><html><head><title>Pricing</title>
${ld({
  "@context": "https://schema.org",
  "@type": "Product",
  name: "tl;dv",
  offers: [
    { "@type": "Offer", name: "Pro — billed monthly", price: "29.00", priceCurrency: "EUR", priceSpecification: { "@type": "UnitPriceSpecification", price: "29.00", priceCurrency: "EUR", unitText: "seat" } },
    { "@type": "Offer", name: "Pro — billed annually (18.00 EUR per seat/month)", price: "216.00", priceCurrency: "EUR" },
    { "@type": "Offer", name: "Pro — billed monthly", price: "29.00", priceCurrency: "EUR", priceSpecification: { unitText: "seat" } },
  ],
})}
${ld({ "@graph": [{ "@type": "SoftwareApplication", name: "Recorder", offers: { "@type": "Offer", price: 0, priceCurrency: "eur" } }] })}
<script type="application/ld+json">{ not json</script>
<script type="application/ld+json">${JSON.stringify({ "@type": "Offer", name: "No amount", price: "ask us", priceCurrency: "EUR" })}</script>
</head><body><div id="root"></div></body></html>`;

describe("prices a page states for search engines", () => {
  it("reads the offers in a page's JSON-LD, once each, and skips broken blocks and offers without an amount", () => {
    expect(offersInHtml(PRICING_PAGE)).toEqual([
      { name: "Pro — billed monthly", amount: "29.00", currency: "EUR", unit: "seat" },
      { name: "Pro — billed annually (18.00 EUR per seat/month)", amount: "216.00", currency: "EUR", unit: null },
      // An offer without its own name takes its product's.
      { name: "Recorder", amount: "0", currency: "EUR", unit: null },
    ]);
  });

  it("finds nothing in a page without price data", () => {
    expect(offersInHtml("<html><body><h1>Preise</h1><p>Kontaktieren Sie uns</p></body></html>")).toEqual([]);
  });

  it("writes the offers as lines of the page, so a price read from them has a quote", () => {
    expect(offersText([{ name: "Pro — billed monthly", amount: "29.00", currency: "EUR", unit: "seat" }])).toBe(
      "\n\nPrices stated in the page's data for search engines:\n- Pro — billed monthly: 29.00 EUR per seat",
    );
    expect(offersText([])).toBe("");
  });

  it("downloads the page's HTML, and fails when it has no price data", async () => {
    const url = "https://shop.test/de/pricing";
    expect(await pageOffers(url, recordedFetch([{ match: url, body: PRICING_PAGE }]))).toHaveLength(3);
    await expect(pageOffers(url, recordedFetch([{ match: url, body: "<html><body>Preise</body></html>" }]))).rejects.toThrow(/no price data/);
  });
});
