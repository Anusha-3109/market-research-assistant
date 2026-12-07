import type { Client } from "@libsql/client";
import { log } from "@/lib/log";
import { safeFetch, safeFetchBytes } from "@/lib/net/safe-fetch";
import type { Source } from "@/lib/report/schema";
import { findPreviewImage, PREVIEW_IMAGE_TYPES } from "@/lib/sources/preview-image";
import { UsageRecorder } from "@/lib/usage/recorder";

/**
 * The picture for a source's link preview: the page's head is read for its
 * og:image or twitter:image, and that picture is downloaded through the same
 * safe download as every page read (public addresses only, checked at
 * connection time, size, time and type limits). Both reads are recorded in
 * the run's usage. Results, also "no picture", are kept in memory, so hovering
 * the same link again reads nothing.
 */

export interface Picture {
  type: string;
  bytes: Uint8Array;
}

const PAGE_LIMIT = 1_500_000; // bytes of the page read for its head
const PICTURE_LIMIT = 600_000; // bytes: a preview picture, not a poster
const TIMEOUT_MS = 6_000;
const KEEP = 150; // pictures (or "none") remembered

const cache = new Map<string, Promise<Picture | null>>();

export interface PreviewDeps {
  fetchPage: typeof safeFetch;
  fetchPicture: typeof safeFetchBytes;
}

const defaults: PreviewDeps = { fetchPage: safeFetch, fetchPicture: safeFetchBytes };

export function clearPreviewCacheForTests(): void {
  cache.clear();
}

async function load(db: Client, runId: string, source: Source, deps: PreviewDeps): Promise<Picture | null> {
  const recorder = new UsageRecorder(db);
  try {
    const page = await recorder.track(
      { runId, step: "link_preview", kind: "page_read", provider: "plain_reader", target: source.url },
      () => deps.fetchPage(source.url, { timeoutMs: TIMEOUT_MS, maxBytes: PAGE_LIMIT, allowedTypes: ["text/html", "application/xhtml+xml"] }),
      (r) => ({ credits: 0, costUsd: 0, costSource: "estimated", count: r.text.length, unit: "characters" }),
    );
    const address = findPreviewImage(page.result.text, page.result.finalUrl);
    if (!address) return null;
    const picture = await recorder.track(
      { runId, step: "link_preview", kind: "page_read", provider: "plain_reader", target: address },
      () => deps.fetchPicture(address, { timeoutMs: TIMEOUT_MS, maxBytes: PICTURE_LIMIT, allowedTypes: PREVIEW_IMAGE_TYPES }),
      (r) => ({ credits: 0, costUsd: 0, costSource: "estimated", count: r.bytes.byteLength, unit: "characters" }),
    );
    return { type: picture.result.contentType, bytes: picture.result.bytes };
  } catch (error) {
    // Many sites refuse automated reads; a card without a picture is fine.
    log("info", "link_preview.none", "No preview picture for a source.", {
      runId,
      sourceId: source.id,
      reason: error instanceof Error ? error.name : "unknown",
    });
    return null;
  }
}

/**
 * The answer for a picture: its bytes with headers that keep the browser from
 * treating it as anything but a picture of an allowed type; 204 for none.
 */
export function pictureResponse(picture: Picture | null): Response {
  if (!picture || !PREVIEW_IMAGE_TYPES.includes(picture.type)) {
    return new Response(null, { status: 204, headers: { "Cache-Control": "private, max-age=3600" } });
  }
  return new Response(picture.bytes as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": picture.type,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

/** The source's preview picture, or null when the page has none or cannot be read. */
export function previewPicture(db: Client, runId: string, source: Source, deps: PreviewDeps = defaults): Promise<Picture | null> {
  const key = source.url;
  const hit = cache.get(key);
  if (hit) return hit;
  const pending = load(db, runId, source, deps);
  cache.set(key, pending);
  if (cache.size > KEEP) cache.delete(cache.keys().next().value as string);
  return pending;
}
