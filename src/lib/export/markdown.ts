import type { Report } from "@/lib/report/schema";
import { reportOutline, type Line } from "@/lib/export/outline";

/**
 * A saved report as Markdown. Text from web pages is escaped, so a page cannot
 * add its own links, images, headings or HTML to the file.
 */

/**
 * Escapes what Markdown or HTML could read as formatting inside a line: emphasis,
 * code, links and images ([ ] and !), HTML tags, tables and strike-through. Text
 * never starts a line here (it follows "- " or "## "), so list and heading marks
 * at a line's start cannot occur.
 */
export function mdText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/[\\`*_[\]<>!|~]/g, (c) => `\\${c}`);
}

/** A link target: angle brackets keep spaces and brackets in the address from ending it early. */
const mdUrl = (url: string) => `<${url.replace(/[<>\s]/g, encodeURIComponent)}>`;

function line(l: Line): string {
  const tags = l.tags.map((t) => ` *(${mdText(t)})*`).join("");
  const refs = l.refs.length ? ` ${l.refs.map((n) => `[${n}]`).join("")}` : "";
  const text = l.left ? `~~${mdText(l.left)}~~: ${mdText(l.text)}` : mdText(l.text);
  return `- ${text}${refs}${tags}`;
}

export function reportMarkdown(report: Report): string {
  const o = reportOutline(report);
  const out: string[] = [
    `# ${mdText(o.title)}`,
    "",
    `${o.kind} · ${mdText(o.subject)} · ${o.date}`,
    "",
    `${o.summary.join(" · ")}. Numbers in brackets point to the sources at the end. *Analysis* is Markavi's own judgement, resting on the facts it names; market sizes are estimates by others.`,
  ];
  for (const b of o.blocks) {
    out.push("", `## ${mdText(b.title)}`, "");
    out.push(...(b.lines.length ? b.lines.map(line) : ["Nothing found."]));
  }
  out.push("", "## Sources", "");
  for (const s of o.sources) {
    const title = s.url ? `[${mdText(s.title)}](${mdUrl(s.url)})` : mdText(s.title);
    out.push(`${s.n}. ${title} · ${mdText(s.site)}${s.label ? ` *(${s.label})*` : ""}`);
  }
  out.push("", "---", "", "Made with Markavi. Check important facts in the sources before you rely on them.", "");
  return out.join("\n");
}
