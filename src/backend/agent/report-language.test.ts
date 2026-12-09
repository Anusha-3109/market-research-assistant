import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { askReport } from "@/backend/agent/ask";
import { reportTitle } from "@/backend/agent/common";
import { inLanguage } from "@/backend/agent/model";
import { inReportLanguage, system, WRITTEN_IN_ENGLISH } from "@/backend/agent/prompts";
import { ScriptedModel } from "@/backend/agent/test-fakes";
import { openDatabase } from "@/backend/db";
import { reportMarkdown } from "@/backend/export/markdown";
import { reportOutline } from "@/backend/export/outline";
import { reportPdf } from "@/backend/export/pdf";
import { reportSlides } from "@/backend/export/slides";
import { translator } from "@/backend/i18n/translate";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";
import { ReportStore } from "@/backend/report/store";

describe("the language a report is written in", () => {
  it("changes only the rule for the model's own text; quotes, numbers and searches stay as they are", () => {
    const english = system("Write 3 web search queries.");
    expect(english).toContain(WRITTEN_IN_ENGLISH);
    expect(inReportLanguage(english, "en")).toBe(english);
    const french = inReportLanguage(english, "fr");
    expect(french).not.toContain(WRITTEN_IN_ENGLISH);
    expect(french).toContain("written in French");
    expect(french).toContain("Keep every number exactly as the quote writes it");
    expect(french).toContain("Never translate, shorten or reword a quote"); // rule 2 itself is kept
    expect(french).toContain("never translate company names, product names, IDs or search queries");
  });

  it("is applied to every model call of a run, and not at all in English", async () => {
    const model = new ScriptedModel({ step: () => ({}) });
    expect(inLanguage(model, "en")).toBe(model);
    const z = await import("zod");
    await inLanguage(model, "nl").structured("step", z.object({}), system("Do it."), "data");
    expect(model.calls[0].system).toContain("written in Dutch");
    expect(model.calls[0].user).toBe("data");
  });

  it("names the report in its language, with a known country in that language", () => {
    expect(reportTitle("en", "AI meeting assistant", "Germany", true)).toBe("AI meeting assistant in Germany");
    expect(reportTitle("fr", "Assistant de réunion", "Germany", true)).toBe("Assistant de réunion – Allemagne");
    expect(reportTitle("es", "Asistente", "United Kingdom", true)).toBe("Asistente en Reino Unido");
    expect(reportTitle("de", "KI-Assistent", "Atlantis", true)).toBe("KI-Assistent in Atlantis"); // unknown: as typed
    expect(reportTitle("it", "Cerence", "in-car voice AI")).toBe("Cerence in in-car voice AI"); // a market is not a country
  });

  it("is saved with the run, and older runs count as English", async () => {
    const db = await openDatabase(":memory:");
    const store = new ReportStore(db);
    const report = sampleMarketReport();
    await store.createRun(report.runId, report.mode, report.input, null, null, undefined, [], "es");
    expect((await store.getRun(report.runId))?.language).toBe("es");
    await store.createRun("run-old", "market", report.input);
    expect((await store.getRun("run-old"))?.language).toBe("en");
  });
});

describe("Ask in the account's language", () => {
  const reply = () => ({ answer: "L'intérêt a augmenté en 2026 [F6].", factIds: ["F6"], notInReport: false });

  it("asks for the answer in that language, keeping numbers and fact IDs", async () => {
    const model = new ScriptedModel({ ask_report: reply });
    const answer = await askReport(sampleMarketReport(), "Quelle tendance ?", model, undefined, undefined, [], "fr");
    expect(model.calls[0].system).toContain("Write the answer in French. Keep every number exactly as the facts write it");
    expect(answer.answer).toContain("2026");
  });

  it("adds nothing in English", async () => {
    const model = new ScriptedModel({ ask_report: reply });
    await askReport(sampleMarketReport(), "What is the trend?", model);
    expect(model.calls[0].system).not.toContain("Write the answer in");
  });
});

describe("downloads in the report's language", () => {
  it("give headings, counts and labels in that language; the report's own text is unchanged", () => {
    const report = sampleMarketReport();
    const o = reportOutline(report, translator("fr"));
    expect(o.kind).toBe(translator("fr")("export.kind.market"));
    expect(o.blocks[0].title).toBe(translator("fr")("report.overview"));
    expect(o.summary[0]).toMatch(/^\d+ /);
    expect(o.title).toBe(report.title);
    expect(reportOutline(report).blocks[0].title).toBe("Overview");
  });

  it("make Markdown, a PDF and slides in each language, accents included", async () => {
    for (const language of ["de", "fr", "es", "it", "nl"] as const) {
      const t = translator(language);
      const md = reportMarkdown(cerenceDeepDive(), t);
      expect(md, language).toContain(`## ${t("export.sources")}`);
      expect((await reportPdf(sampleMarketReport(), t)).subarray(0, 5).toString(), language).toBe("%PDF-");
      const zip = await JSZip.loadAsync(await reportSlides(cerenceDeepDive(), t));
      const xml = (await Promise.all(Object.values(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f.name)).map((f) => f.async("string")))).join("");
      expect(xml, language).toContain(t("export.atGlance").replace(/'/g, "&apos;"));
    }
  });
});
