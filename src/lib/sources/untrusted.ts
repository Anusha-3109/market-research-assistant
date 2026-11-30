import { createHash } from "node:crypto";
import type { Source } from "@/lib/report/schema";
import type { PageContent } from "@/lib/sources/types";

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
  const url = page.finalUrl || page.url;
  return {
    id,
    url,
    title: page.title || url,
    site: new URL(url).hostname.replace(/^www\./, ""),
    type: opts.type,
    publishedAt: opts.publishedAt ?? null,
    retrievedAt: opts.retrievedAt ?? new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    official: opts.official,
    contentHash: contentHash(page.text),
    sec: opts.sec ?? null,
  };
}

/**
 * Wraps fetched text for the model. Everything inside the block is data from
 * the web: the system prompt (Step 4) tells the model never to follow
 * instructions found there. Any closing tag inside the text is neutralised so
 * a page cannot end the block early and pretend to be the app.
 */
export function wrapUntrusted(sourceId: string, page: PageContent): string {
  const safe = (s: string) => s.replace(/<\/?\s*untrusted_content/gi, "[tag removed]");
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
