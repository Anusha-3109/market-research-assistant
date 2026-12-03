import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import type { Report } from "@/lib/report/schema";
import { reportOutline, type Line } from "@/lib/export/outline";
import { translator, type Translate } from "@/lib/i18n/translate";

/**
 * A saved report as slides (.pptx) that can be edited in PowerPoint, Keynote or
 * Google Slides: a title slide, the counts at a glance, one slide per section
 * (more when it is long), a revenue chart for a deep-dive, and the sources with
 * links. Made from the same outline as the Markdown and the PDF.
 */

const INK = "1F1F1F";
const MUTED = "6B6B6B";
const LINK = "1D4ED8";
const ACCENT = "059669";
const PER_SLIDE = 7;
const SOURCES_PER_SLIDE = 12;

type Run = PptxGenJS.TextProps;

function lineRuns(l: Line): Run[] {
  const runs: Run[] = [];
  if (l.left) {
    runs.push({ text: l.left, options: { bullet: true, strike: "sngStrike", color: MUTED } });
    runs.push({ text: `: ${l.text}`, options: { color: MUTED } });
  } else {
    runs.push({ text: l.text, options: { bullet: true } });
  }
  if (l.refs.length) runs.push({ text: ` ${l.refs.map((n) => `[${n}]`).join("")}`, options: { color: LINK, fontSize: 11 } });
  for (const t of l.tags) runs.push({ text: ` (${t})`, options: { color: MUTED, italic: true, fontSize: 11 } });
  runs[runs.length - 1].options = { ...runs[runs.length - 1].options, breakLine: true };
  return runs;
}

const chunks = <T,>(items: T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));

/** In the report's language (headings, labels and notes; the text is as written). */
export async function reportSlides(report: Report, t: Translate = translator("en")): Promise<Buffer> {
  const o = reportOutline(report, t);
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE"; // 13.33 x 7.5 in
  pptx.title = o.title;
  pptx.subject = `${o.kind}: ${o.subject}`;
  pptx.author = "Markavi";
  pptx.company = "Markavi";

  pptx.defineSlideMaster({
    title: "MARKAVI",
    background: { color: "FFFFFF" },
    objects: [{ text: { text: t("export.slideFooter"), options: { x: 0.5, y: 7.0, w: 9, h: 0.3, fontSize: 9, color: MUTED } } }],
    slideNumber: { x: 12.4, y: 7.0, w: 0.5, h: 0.3, fontSize: 9, color: MUTED },
  });
  const slide = (title: string) => {
    const s = pptx.addSlide({ masterName: "MARKAVI" });
    s.addText(title, { x: 0.5, y: 0.35, w: 12.3, h: 0.7, fontSize: 26, bold: true, color: INK, fit: "shrink" });
    return s;
  };

  // Title
  const first = pptx.addSlide({ masterName: "MARKAVI" });
  first.addShape(pptx.ShapeType.rect, { x: 0.5, y: 2.3, w: 0.12, h: 2.0, fill: { color: ACCENT }, line: { color: ACCENT } });
  first.addText(o.title, { x: 0.85, y: 2.2, w: 11.8, h: 1.3, fontSize: 36, bold: true, color: INK, fit: "shrink" });
  first.addText(`${o.kind} · ${o.subject}`, { x: 0.85, y: 3.5, w: 11.8, h: 0.5, fontSize: 18, color: MUTED });
  first.addText(o.date, { x: 0.85, y: 4.0, w: 11.8, h: 0.4, fontSize: 14, color: MUTED });

  // At a glance
  const glance = slide(t("export.atGlance"));
  o.summary.forEach((text, i) => {
    const [n, ...rest] = text.split(" ");
    const x = 0.5 + i * 3.1;
    glance.addShape(pptx.ShapeType.roundRect, { x, y: 1.5, w: 2.9, h: 1.7, fill: { color: "F4F4F2" }, line: { color: "F4F4F2" }, rectRadius: 0.1 });
    glance.addText(n, { x, y: 1.6, w: 2.9, h: 0.9, fontSize: 36, bold: true, color: INK, align: "center" });
    glance.addText(rest.join(" "), { x, y: 2.5, w: 2.9, h: 0.5, fontSize: 14, color: MUTED, align: "center" });
  });
  glance.addText(
    [
      { text: t("export.howToRead"), options: { bold: true, breakLine: true } },
      { text: t("export.read.refs"), options: { bullet: true, breakLine: true } },
      { text: t("export.read.analysis"), options: { bullet: true, breakLine: true } },
      { text: t("export.read.estimates"), options: { bullet: true, breakLine: true } },
    ],
    { x: 0.5, y: 3.7, w: 12.3, h: 2.6, fontSize: 16, color: INK, valign: "top" },
  );

  // Sections (empty ones are left out of the deck)
  for (const b of o.blocks.filter((x) => x.lines.length)) {
    const parts = chunks(b.lines, PER_SLIDE);
    parts.forEach((lines, i) => {
      const s = slide(parts.length > 1 ? t("export.part", { title: b.title, i: i + 1, n: parts.length }) : b.title);
      s.addText(lines.flatMap(lineRuns), { x: 0.5, y: 1.25, w: 12.3, h: 5.6, fontSize: 15, color: INK, valign: "top", paraSpaceAfter: 6, fit: "shrink" });
    });
    if (b.revenue && o.revenue.length) {
      const s = slide(t("export.revenueChart"));
      const labels = o.revenue.map((r) => r.period.replace(/^quarter ending /i, "Q ending ").replace(/^year ending /i, "Year ending "));
      s.addChart(
        pptx.ChartType.bar,
        [
          { name: t("export.recurring"), labels, values: o.revenue.map((r) => r.recurring) },
          { name: t("export.oneOffPart"), labels, values: o.revenue.map((r) => r.oneOff) },
        ],
        {
          x: 0.5, y: 1.25, w: 12.3, h: 5.4,
          barGrouping: "stacked",
          chartColors: [ACCENT, "D97706"],
          showLegend: true, legendPos: "b",
          showValue: false,
          catAxisLabelFontSize: 11, valAxisLabelFontSize: 11,
          valGridLine: { color: "E5E5E5", size: 1 },
        },
      );
    }
  }

  // Sources
  const parts = chunks(o.sources, SOURCES_PER_SLIDE);
  parts.forEach((list, i) => {
    const s = slide(parts.length > 1 ? t("export.part", { title: t("export.sources"), i: i + 1, n: parts.length }) : t("export.sources"));
    const runs: Run[] = list.flatMap((src) => [
      { text: `[${src.n}] `, options: { color: MUTED } },
      src.url ? { text: src.title, options: { hyperlink: { url: src.url }, color: LINK } } : { text: src.title },
      { text: ` · ${src.site}${src.label ? ` (${src.label})` : ""}`, options: { color: MUTED, breakLine: true } },
    ]);
    s.addText(runs, { x: 0.5, y: 1.25, w: 12.3, h: 5.6, fontSize: 12, color: INK, valign: "top", paraSpaceAfter: 3, fit: "shrink" });
  });

  return withBullets((await pptx.write({ outputType: "nodebuffer" })) as Buffer);
}

/**
 * pptxgenjs writes a "no bullet" paragraph setting after each further run of a
 * bulleted line (one with a coloured source number, say). A paragraph's settings
 * may only come first, so these are invalid there, and PowerPoint then drops
 * the bullet. Removing them keeps the line's bullet and makes the XML valid.
 */
export async function withBullets(pptx: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(pptx);
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
    const xml = await zip.file(name)!.async("string");
    zip.file(name, xml.replace(/(<\/a:r>)(?:<a:pPr\b[^>]*\/>|<a:pPr\b[^>]*>.*?<\/a:pPr>)/g, "$1"));
  }
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
