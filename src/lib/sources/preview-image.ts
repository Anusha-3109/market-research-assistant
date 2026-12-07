// The picture a page offers for link previews (its og:image or twitter:image),
// found in the page's own head. Only the address is read from the page; the
// page's text never reaches the model or the user. Fetched content is data:
// a picture address that is not plain http or https is ignored.

/** Picture types a link preview may show. SVG is left out: it can carry scripts. */
export const PREVIEW_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];

/** The preview tags in order of preference. */
const KEYS = ["og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"];

const HEAD_LIMIT = 300_000; // characters: preview tags sit in the head

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#x2F;/gi, "/")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function attributes(tag: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    found.set(m[1].toLowerCase(), decodeEntities((m[3] ?? m[4] ?? m[5] ?? "").trim()));
  }
  return found;
}

/** A picture address made absolute, or null if it is not a plain http or https address. */
export function absolutePicture(raw: string, base: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** The page's preview picture address, or null when it offers none. */
export function findPreviewImage(html: string, pageUrl: string): string | null {
  const head = html.slice(0, HEAD_LIMIT).split(/<\/head>/i)[0];
  const byKey = new Map<string, string>();
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(m[0]);
    const key = (attrs.get("property") ?? attrs.get("name") ?? "").toLowerCase();
    const content = attrs.get("content");
    if (key && content && !byKey.has(key)) byKey.set(key, content);
  }
  for (const key of KEYS) {
    const picture = absolutePicture(byKey.get(key) ?? "", pageUrl);
    if (picture) return picture;
  }
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributes(m[0]);
    if ((attrs.get("rel") ?? "").toLowerCase() === "image_src") {
      const picture = absolutePicture(attrs.get("href") ?? "", pageUrl);
      if (picture) return picture;
    }
  }
  return null;
}
