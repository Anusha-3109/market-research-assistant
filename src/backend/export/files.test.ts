import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { pdfText, reportPdf } from "@/backend/export/pdf";
import { reportSlides } from "@/backend/export/slides";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";

async function slidesXml(pptx: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(pptx);
  const slides = Object.values(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f.name));
  return (await Promise.all(slides.map((f) => f.async("string")))).join("\n");
}

describe("PDF and slides", () => {
  it("uses plain signs where the PDF font has none (the minus in 'F3 − F5')", () => {
    expect(pdfText("F3 − F5 = 115.1 − 49.5 → 65.6")).toBe("F3 - F5 = 115.1 - 49.5 -> 65.6");
    expect(pdfText("Mülheim 49,99 € – “quoted”")).toBe("Mülheim 49,99 € – “quoted”"); // the font has these
  });

  it("makes a valid PDF for each kind of report", async () => {
    for (const report of [sampleMarketReport(), cerenceDeepDive()]) {
      const pdf = await reportPdf(report);
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(pdf.length).toBeGreaterThan(2000);
    }
  }, 30_000);

  it("makes a valid .pptx for each kind of report, with the chart for a deep-dive", async () => {
    const market = await reportSlides(sampleMarketReport());
    expect(market.subarray(0, 2).toString()).toBe("PK"); // a .pptx is a zip file
    const deepDive = await reportSlides(cerenceDeepDive());
    expect(Object.keys((await JSZip.loadAsync(deepDive)).files).some((n) => n.startsWith("ppt/charts/chart"))).toBe(true);
    expect(Object.keys((await JSZip.loadAsync(market)).files).some((n) => n.startsWith("ppt/charts/chart"))).toBe(false);
  }, 30_000);

  it("keeps the bullet on lines with a source number (paragraph settings only at a paragraph's start)", async () => {
    const xml = await slidesXml(await reportSlides(cerenceDeepDive()));
    expect(xml).toContain("<a:buChar");
    expect(xml).not.toMatch(/<\/a:r><a:pPr/);
  }, 30_000);

  it("keeps text from a web page as plain text in the PDF and the slides", async () => {
    const report = sampleMarketReport();
    report.body.trends[0] = { ...report.body.trends[0], claim: "<b>bold</b> & [link](javascript:alert(1))" };
    expect((await reportPdf(report)).subarray(0, 5).toString()).toBe("%PDF-");
    const pptx = await reportSlides(report);
    expect(await slidesXml(pptx)).toContain("&lt;b&gt;bold&lt;/b&gt; &amp; [link](javascript:alert(1))"); // shown as text
    const rels = await Promise.all(Object.values((await JSZip.loadAsync(pptx)).files).filter((f) => f.name.endsWith(".rels")).map((f) => f.async("string")));
    expect(rels.join("")).not.toContain("javascript:"); // never made into a link
  }, 30_000);
});
