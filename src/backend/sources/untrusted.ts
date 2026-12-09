import { createHash } from "node:crypto";
import type { Source } from "@/backend/report/schema";
import type { PageContent } from "@/backend/sources/types";

/** Fingerprint of the text that was read, stored with the source. */
export function contentHash(text: string): string {
  return `sha256:${createHash("sha256").update(text).digest("hex")}`;
}

/** Turns a page that was read into a Source record for a report. */
export function toSource(
  page: PageContent,
  id: string,
  opts: {
    type: Source["type"];
    official: boolean;
    publishedAt?: string | null;
    sec?: Source["sec"];
    retrievedAt?: string;
  },
): Source {
  const address = page.finalUrl || page.url;
  // An Internet Archive copy links to the copy that was read; its site stays the page's own.
  const url = page.archived?.url ?? address;
  return {
    id,
    url,
    title: page.title || url,
    site: new URL(address).hostname.replace(/^www\./, ""),
    type: opts.type,
    publishedAt: opts.publishedAt ?? null,
    retrievedAt: opts.retrievedAt ?? new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    official: opts.official,
    contentHash: contentHash(page.text),
    sec: opts.sec ?? null,
  };
}

/**
 * Characters a person cannot see but a model reads: zero-width characters,
 * the soft hyphen, text-direction controls and Unicode "tag" characters
 * (U+E0000–U+E007F), which can spell out a whole hidden instruction.
 */
export const INVISIBLE = /[\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]|\udb40[\udc00-\udc7f]/g;

/**
 * Lookalikes mapped one to one to plain ASCII (full-width letters and
 * brackets, small and angle brackets), only to find tags written with them.
 * Same length as the input, so positions match the original text.
 */
function asciiProbe(text: string): string {
  return text.replace(/[\uff01-\uff5e\ufe64\ufe65\u2039\u203a\u2329\u232a\u3008\u3009\u29fc\u29fd\u2215\u2044]/g, (c) => {
    const code = c.charCodeAt(0);
    if (code >= 0xff01 && code <= 0xff5e) return String.fromCharCode(code - 0xfee0);
    if ("\ufe64\u2039\u2329\u3008\u29fc".includes(c)) return "<";
    if ("\ufe65\u203a\u232a\u3009\u29fd".includes(c)) return ">";
    return "/";
  });
}

/**
 * Makes text from outside the app safe to put between the app's own tags:
 * hidden characters are removed, and any of the given tags written into the
 * text (also with lookalike characters or hidden characters inside) is
 * replaced with "[tag removed]", so the text cannot end its block early and
 * pretend to be the app. Everything else is left exactly as it was, so
 * quotes still match the page.
 */
export function cleanUntrusted(text: string, tags: readonly string[] = ["untrusted_content"]): string {
  const visible = text.replace(INVISIBLE, "");
  const pattern = new RegExp(`<\\s*/?\\s*(${tags.join("|")})`, "gi");
  const probe = asciiProbe(visible);
  let out = "";
  let last = 0;
  for (const m of probe.matchAll(pattern)) {
    out += visible.slice(last, m.index) + "[tag removed]";
    last = m.index + m[0].length;
  }
  return out + visible.slice(last);
}

/**
 * Wraps fetched text for the model. Everything inside the block is data from
 * the web: the system prompt (Step 4) tells the model never to follow
 * instructions found there. Hidden characters are removed and any tag inside
 * the text is neutralised (cleanUntrusted).
 */
export function wrapUntrusted(sourceId: string, page: PageContent): string {
  const safe = (s: string) => cleanUntrusted(s);
  return [
    `<untrusted_content source="${sourceId}" url="${safe(page.finalUrl || page.url).replace(/"/g, "%22")}">`,
    `Title: ${safe(page.title)}`,
    safe(page.text),
    page.truncated ? "[text cut at the length limit]" : "",
    `</untrusted_content>`,
  ]
    .filter((line) => line !== "")
    .join("\n");
}
