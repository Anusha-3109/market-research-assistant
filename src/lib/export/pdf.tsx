import { Document, Link, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { Report } from "@/lib/report/schema";
import { reportOutline, type Line } from "@/lib/export/outline";
import { translator, type Translate } from "@/lib/i18n/translate";

/**
 * A saved report as a PDF, made on the server from the same outline as the
 * Markdown and the slides. Text is set as text (never read as markup), and
 * the source list links only to http and https addresses.
 */

const s = StyleSheet.create({
  page: { paddingVertical: 44, paddingHorizontal: 48, fontSize: 10, fontFamily: "Helvetica", color: "#1f1f1f", lineHeight: 1.4 },
  title: { fontSize: 18, fontFamily: "Helvetica-Bold", lineHeight: 1.25, marginBottom: 6 },
  meta: { fontSize: 9, color: "#666666", marginBottom: 10 },
  note: { fontSize: 8.5, color: "#666666", marginBottom: 6 },
  h2: { fontSize: 12, fontFamily: "Helvetica-Bold", marginTop: 14, marginBottom: 5 },
  row: { flexDirection: "row", marginBottom: 3 },
  bullet: { width: 10 },
  body: { flex: 1 },
  refs: { fontSize: 7.5, color: "#1d4ed8" },
  tag: { fontSize: 8, color: "#6b6b6b", fontFamily: "Helvetica-Oblique" },
  struck: { textDecoration: "line-through", color: "#6b6b6b" },
  empty: { color: "#6b6b6b" },
  source: { flexDirection: "row", marginBottom: 3, fontSize: 9 },
  n: { width: 22, color: "#6b6b6b" },
  link: { color: "#1d4ed8", textDecoration: "none" },
  footer: { position: "absolute", bottom: 22, left: 48, right: 48, fontSize: 8, color: "#888888", flexDirection: "row", justifyContent: "space-between" },
});

/**
 * The built-in PDF font (Helvetica) has no glyph for some signs the reports use,
 * such as the minus sign in "F3 − F5"; they would disappear. Use plain ones.
 */
const PLAIN: Record<string, string> = { "−": "-", "→": "->", "←": "<-", "≈": "~", "≤": "<=", "≥": ">=", "×": "x", " ": " ", " ": " " };
export const pdfText = (s: string) => s.replace(/[−→←≈≤≥×  ]/g, (c) => PLAIN[c]);

function plain(line: Line): Line {
  return { ...line, text: pdfText(line.text), left: line.left && pdfText(line.left), tags: line.tags.map(pdfText) };
}

function LineRow({ line }: { line: Line }) {
  return (
    <View style={s.row} wrap={false}>
      <Text style={s.bullet}>•</Text>
      <Text style={s.body}>
        {line.left ? (
          <>
            <Text style={s.struck}>{line.left}</Text>: {line.text}
          </>
        ) : (
          line.text
        )}
        {line.refs.length > 0 && <Text style={s.refs}> {line.refs.map((n) => `[${n}]`).join("")}</Text>}
        {line.tags.map((t) => (
          <Text key={t} style={s.tag}> ({t})</Text>
        ))}
      </Text>
    </View>
  );
}

function ReportPdf({ report, t }: { report: Report; t: Translate }) {
  const o = reportOutline(report, t);
  return (
    <Document title={o.title} author="Markavi" subject={`${o.kind}: ${o.subject}`} creator="Markavi" producer="Markavi">
      <Page size="A4" style={s.page}>
        <Text style={s.title}>{pdfText(o.title)}</Text>
        <Text style={s.meta}>
          {o.kind} · {pdfText(o.subject)} · {o.date} · {o.summary.join(" · ")}
        </Text>
        <Text style={s.note}>
          {pdfText(t("export.note"))}
        </Text>
        {o.blocks.map((b) => (
          <View key={b.title}>
            <Text style={s.h2} minPresenceAhead={24}>
              {b.title}
            </Text>
            {b.lines.length ? b.lines.map((l, i) => <LineRow key={i} line={plain(l)} />) : <Text style={s.empty}>{t("common.nothingFound")}</Text>}
          </View>
        ))}
        <Text style={s.h2} minPresenceAhead={24}>
          {t("export.sources")}
        </Text>
        {o.sources.map((src) => (
          <View key={src.n} style={s.source} wrap={false}>
            <Text style={s.n}>[{src.n}]</Text>
            <Text style={s.body}>
              {src.url ? (
                <Link src={src.url} style={s.link}>
                  {pdfText(src.title)}
                </Link>
              ) : (
                pdfText(src.title)
              )}{" "}
              · {src.site}
              {src.label && <Text style={s.tag}> ({src.label})</Text>}
            </Text>
          </View>
        ))}
        <View style={s.footer} fixed>
          <Text>{pdfText(t("export.footer"))}</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

/** In the report's language (headings, labels and notes; the text is as written). */
export async function reportPdf(report: Report, t: Translate = translator("en")): Promise<Buffer> {
  return renderToBuffer(<ReportPdf report={report} t={t} />);
}
