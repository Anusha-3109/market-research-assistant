import { describe, expect, it } from "vitest";
import { reportMarkdown } from "@/backend/export/markdown";
import { reportOutline } from "@/backend/export/outline";
import { translator } from "@/backend/i18n/translate";
import { euEntryText, euNoneText, euros } from "@/backend/report/eu-text";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";
import type { DeepDiveReport, EuProjectEntry } from "@/backend/report/schema";

const fact = { kind: "fact" as const, id: "F90", claim: "CERENCE GMBH received an EU contribution of 252788.40 EUR in the project SOUNDS", sourceIds: ["S90"], quote: "CERENCE GMBH (DE), participant, EU contribution 252788.40 EUR", asOf: null };
const entry: EuProjectEntry = {
  company: "Cerence Inc.",
  organisation: "CERENCE GMBH",
  country: "DE",
  role: "participant",
  project: { acronym: "SOUNDS", title: "Service-Oriented Ubiquitous Network-Driven Sound", startDate: "2021-01-01", endDate: "2025-06-30", status: "CLOSED", euContribution: 4136039.28 },
  euContribution: 252788.4,
  partners: ["KATHOLIEKE UNIVERSITEIT LEUVEN", "FRAUNHOFER GESELLSCHAFT ZUR FORDERUNG DER ANGEWANDTEN FORSCHUNG EV"],
  fact,
};

/** The Cerence sample report with one EU project and its CORDIS source. */
function withEu(): DeepDiveReport {
  const report = cerenceDeepDive();
  report.sources.push({ id: "S90", url: "https://cordis.europa.eu/project/id/956369", title: "CORDIS: SOUNDS", site: "cordis.europa.eu", type: "eu_project", publishedAt: "2021-01-01", retrievedAt: "2026-12-04T10:00:00Z", official: false, contentHash: null, sec: null });
  report.body.euFunding = { entries: [entry], searched: ["Cerence Inc."] };
  return report;
}

describe("EU funding as text", () => {
  it("says who, as which organisation, the role and the money, in the report's language", () => {
    const en = euEntryText(entry, translator("en"), "en-GB");
    expect(en.project).toBe("SOUNDS: Service-Oriented Ubiquitous Network-Driven Sound (2021–2025)");
    expect(en.line).toBe("Cerence Inc. as CERENCE GMBH (DE), participant: €252,788 of the project's €4,136,039 EU funding");
    expect(en.partners).toMatch(/^Partners: KATHOLIEKE UNIVERSITEIT LEUVEN, FRAUNHOFER/);
    const de = euEntryText(entry, translator("de"), "de-DE");
    expect(de.line).toBe("Cerence Inc. als CERENCE GMBH (DE), Teilnehmer: €252.788 von €4.136.039 EU-Förderung des Projekts");
  });

  it("says 'no EU funding of its own' and keeps the name once when it is the same", () => {
    const own = euEntryText({ ...entry, company: "CERENCE GMBH", euContribution: 0, role: "other" }, translator("en"), "en-GB");
    expect(own.line).toBe("CERENCE GMBH (DE), associated partner: no EU funding of its own");
  });

  it("says for whom nothing was found, and nothing for older reports", () => {
    expect(euNoneText({ entries: [], searched: ["Tucan.ai", "Sally"] }, translator("en"))).toBe("No EU-funded projects were found for Tucan.ai, Sally.");
    expect(euNoneText(undefined, translator("en"))).toBeNull();
    expect(euNoneText({ entries: [], searched: [] }, translator("en"))).toBeNull();
    expect(euros(1234.5, "en-GB")).toBe("€1,235");
  });
});

describe("EU funding in the downloads", () => {
  it("is a section with its CORDIS source number and the EU database label", () => {
    const report = withEu();
    const o = reportOutline(report, translator("en"));
    const block = o.blocks.find((b) => b.title === "EU funding")!;
    expect(block.lines[0].refs).toEqual([report.sources.length]);
    expect(block.lines[0].text).toMatch(/^SOUNDS: .* — Cerence Inc\. as CERENCE GMBH \(DE\), participant: €252,788/);
    expect(o.sources.at(-1)?.label).toBe("EU database");
    expect(reportMarkdown(report, translator("en"))).toContain("## EU funding");
  });

  it("uses the report language's number format", () => {
    const o = reportOutline(withEu(), translator("de"));
    expect(o.blocks.find((b) => b.title === "EU-Förderung")!.lines[0].text).toContain("€252.788");
  });

  it("is left out of reports made before EU funding existed", () => {
    expect(reportOutline(sampleMarketReport(), translator("en")).blocks.some((b) => b.title === "EU funding")).toBe(false);
  });
});
