import { describe, expect, it } from "vitest";
import { mdText, reportMarkdown } from "@/backend/export/markdown";
import { exportFileName, reportOutline, revenueBars, safeUrl } from "@/backend/export/outline";
import { cerenceDeepDive, sampleMarketReport } from "@/backend/report/fixtures";

describe("report outline", () => {
  it("keeps each fact's source numbers and labels analysis and estimates", () => {
    const report = sampleMarketReport();
    const o = reportOutline(report);
    const facts = o.blocks.flatMap((b) => b.lines).filter((l) => !l.tags.includes("analysis") && !l.text.includes("not found"));
    expect(facts.length).toBeGreaterThan(0);
    for (const l of facts) expect(l.refs.length).toBeGreaterThan(0);
    for (const l of o.blocks.flatMap((b) => b.lines)) for (const n of l.refs) expect(n).toBeLessThanOrEqual(report.sources.length);
    expect(o.blocks.find((b) => b.title === "Market size")?.lines.every((l) => l.tags.includes("estimate by others"))).toBe(true);
    // Only the included competitors: the left-out ones are not part of a download.
    const left = report.body.competitors.filter((c) => !c.included);
    expect(left.length).toBeGreaterThan(0);
    const competitorText = o.blocks.find((b) => b.title === "Competitors")!.lines.map((l) => l.text).join(" ");
    for (const c of left) expect(competitorText).not.toContain(c.name);
  });

  it("shows a price on request with its source and counts it in the summary", () => {
    const report = sampleMarketReport();
    Object.assign(report.body.prices[0], { status: "on_request", amount: null, currency: null, period: null });
    const lines = reportOutline(report).blocks.flatMap((b) => b.lines);
    const line = lines.find((l) => l.text === "Protokolla: on request (no price on its website)");
    expect(line?.refs.length).toBeGreaterThan(0);
    expect(reportMarkdown(report)).toContain("1 on request");
  });

  it("keeps an unnamed customer unnamed, and one-off revenue apart", () => {
    const o = reportOutline(cerenceDeepDive());
    const wins = o.blocks.find((b) => b.title === "Customer wins")!.lines.map((l) => l.text);
    expect(wins.some((w) => w.startsWith("BYD"))).toBe(true);
    expect(wins.some((w) => w.includes("(not named by the source)"))).toBe(true);
    expect(o.revenue.some((r) => r.oneOff > 0)).toBe(true);
    expect(o.blocks[0].lines.some((l) => l.tags.includes("one-off"))).toBe(true);
  });

  it("splits a period's reported total into recurring and one-off for the chart, oldest first", () => {
    const bars = revenueBars([
      { period: "quarter ending 2026-03-31", type: "recurring", amount: 64.2 },
      { period: "quarter ending 2025-12-31", type: "recurring", amount: 115.1 },
      { period: "quarter ending 2025-12-31", type: "one_off", amount: 49.5 },
      { period: "quarter ending 2025-09-30", type: "one_off", amount: 5 },
    ]);
    expect(bars).toEqual([
      { period: "quarter ending 2025-09-30", recurring: 0, oneOff: 5 },
      { period: "quarter ending 2025-12-31", recurring: 65.6, oneOff: 49.5 },
      { period: "quarter ending 2026-03-31", recurring: 64.2, oneOff: 0 },
    ]);
  });

  it("drops addresses that are not http or https, and line breaks from fetched text", () => {
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("not a url")).toBeNull();
    expect(safeUrl("https://example.com/a b")).toBe("https://example.com/a%20b");
    const report = sampleMarketReport();
    report.sources[0] = { ...report.sources[0], title: "Line one\nline two" };
    expect(reportOutline(report).sources[0].title).toBe("Line one line two");
  });

  it("names the file by date and title", () => {
    const report = { ...sampleMarketReport(), title: "KI-Meeting-Assistent für Ärzte: Deutschland!", createdAt: "2026-12-01T10:00:00Z" };
    expect(exportFileName(report, "pdf")).toBe("2026-12-01-ki-meeting-assistent-fur-arzte-deutschland.pdf");
    expect(exportFileName({ ...report, title: "???" }, "md")).toBe("2026-12-01-report.md");
  });
});

describe("Markdown export", () => {
  it("has a numbered source list with links and a section per part of the report", () => {
    const report = sampleMarketReport();
    const md = reportMarkdown(report);
    expect(md).toMatch(/^# /);
    for (const title of ["## Competitors", "## Prices", "## Market size", "## SWOT: strengths", "## Sources"]) expect(md).toContain(title);
    expect(md).toContain(`1. [${mdText(report.sources[0].title)}](<${report.sources[0].url}>)`);
    expect(md).toMatch(/\[1\]/);
    expect(md).toContain("*(analysis)*");
  });

  it("cannot be given links, images or HTML by text from a web page", () => {
    const report = sampleMarketReport();
    report.body.trends[0] = { ...report.body.trends[0], claim: "Click [here](https://evil.test) ![x](https://evil.test/x.png) <script>alert(1)</script> # Heading" };
    const md = reportMarkdown(report);
    expect(md).not.toContain("[here](https://evil.test)");
    expect(md).not.toContain("![x]");
    expect(md).not.toContain("<script>");
    expect(md).toContain("\\[here\\](https://evil.test)");
    expect(md).toContain("\\<script\\>");
  });

  it("writes a deep-dive with the unnamed customer still unnamed", () => {
    const md = reportMarkdown(cerenceDeepDive());
    expect(md).toContain("## Revenue (as reported to the SEC)");
    expect(md).toContain("not named by the source");
    expect(md).toContain("*(one-off)*");
  });
});
