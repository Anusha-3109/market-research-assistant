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

/** Picture types a competitor logo may be: the preview types plus ICO site icons (never SVG). */
export const LOGO_IMAGE_TYPES = [...PREVIEW_IMAGE_TYPES, "image/x-icon", "image/vnd.microsoft.icon"];

const MIN_ICON = 48; // pixels: smaller site icons look blurred in a card

/** The largest side named in a link's sizes ("180x180 32x32" gives 180); 0 when none is named. */
function largestSize(sizes: string): number {
  return Math.max(0, ...[...sizes.matchAll(/(\d+)\s*x\s*(\d+)/gi)].map((m) => Math.min(Number(m[1]), Number(m[2]))));
}

/**
 * Addresses that may hold a site's logo, best first: its app icons (largest
 * first; usually a clean square logo), then site icons of at least 48 pixels
 * or of unknown size in a raster format, then its share picture. SVG icons
 * are skipped. Empty when the page offers none.
 */
export function findLogoCandidates(html: string, pageUrl: string): string[] {
  const head = html.slice(0, HEAD_LIMIT).split(/<\/head>/i)[0];
  const apple: { url: string; size: number }[] = [];
  const icons: { url: string; size: number }[] = [];
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributes(m[0]);
    const rel = (attrs.get("rel") ?? "").toLowerCase().split(/\s+/);
    const href = attrs.get("href") ?? "";
    const type = (attrs.get("type") ?? "").toLowerCase();
    if (type.includes("svg") || /\.svg(\?|#|$)/i.test(href)) continue;
    const url = absolutePicture(href, pageUrl);
    if (!url) continue;
    const size = largestSize(attrs.get("sizes") ?? "");
    if (rel.some((r) => r.startsWith("apple-touch-icon"))) apple.push({ url, size });
    else if (rel.includes("icon") && (size >= MIN_ICON || (size === 0 && /\.(png|webp|jpe?g)(\?|#|$)/i.test(href)))) icons.push({ url, size });
  }
  const bySize = (x: { size: number }, y: { size: number }) => y.size - x.size;
  const share = findPreviewImage(html, pageUrl);
  const all = [...apple.sort(bySize), ...icons.sort(bySize)].map((c) => c.url);
  if (share) all.push(share);
  return [...new Set(all)];
}
