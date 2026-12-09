import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "@/backend/db";
import { setLogWriterForTests } from "@/backend/log";
import { BlockedUrlError } from "@/backend/net/safe-fetch";
import type { Source } from "@/backend/report/schema";
import { clearPreviewCacheForTests, competitorLogo, pictureResponse, previewPicture, type PreviewDeps } from "@/backend/sources/link-preview";
import { UsageRecorder } from "@/backend/usage/recorder";

let db: Client;
const source = { id: "S1", url: "https://example.com/pricing", title: "Pricing", site: "example.com" } as Source;
const page = (html: string) => ({ url: source.url, finalUrl: source.url, status: 200, contentType: "text/html", text: html });
const picture = { url: "", finalUrl: "", status: 200, contentType: "image/png", bytes: new Uint8Array([1, 2, 3]) };

beforeEach(async () => {
  db = await openDatabase(":memory:");
  clearPreviewCacheForTests();
  setLogWriterForTests({ out: () => {}, err: () => {} });
});

describe("pictureResponse", () => {
  it("sends an allowed picture with headers that keep it a picture", async () => {
    const res = pictureResponse({ type: "image/png", bytes: new Uint8Array([1, 2, 3]) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("answers 204 for no picture or a type that is not allowed", () => {
    expect(pictureResponse(null).status).toBe(204);
    expect(pictureResponse({ type: "image/svg+xml", bytes: new Uint8Array([60]) }).status).toBe(204);
  });
});

describe("previewPicture", () => {
  it("reads the page's og:image and downloads it, recording both reads", async () => {
    const deps: PreviewDeps = {
      fetchPage: vi.fn(async () => page(`<head><meta property="og:image" content="/card.png"></head>`)),
      fetchPicture: vi.fn(async () => picture),
    };
    const result = await previewPicture(db, "run-1", source, deps);
    expect(result).toEqual({ type: "image/png", bytes: picture.bytes });
    expect(deps.fetchPicture).toHaveBeenCalledWith("https://example.com/card.png", expect.objectContaining({ allowedTypes: expect.not.arrayContaining(["image/svg+xml"]) }));
    const rows = await new UsageRecorder(db).listRun("run-1");
    expect(rows.map((r) => [r.step, r.kind, r.costUsd])).toEqual([
      ["link_preview", "page_read", 0],
      ["link_preview", "page_read", 0],
    ]);
  });

  it("gives no picture when the page offers none, without a second read", async () => {
    const deps: PreviewDeps = { fetchPage: vi.fn(async () => page("<head><title>x</title></head>")), fetchPicture: vi.fn() };
    expect(await previewPicture(db, "run-1", source, deps)).toBeNull();
    expect(deps.fetchPicture).not.toHaveBeenCalled();
  });

  it("gives no picture when the page refuses or is blocked, and records the failed read", async () => {
    const deps: PreviewDeps = {
      fetchPage: vi.fn(async () => {
        throw new BlockedUrlError("private address");
      }),
      fetchPicture: vi.fn(),
    };
    expect(await previewPicture(db, "run-1", source, deps)).toBeNull();
    const rows = await new UsageRecorder(db).listRun("run-1");
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("error");
  });

  it("remembers the answer, so hovering again reads nothing", async () => {
    const deps: PreviewDeps = { fetchPage: vi.fn(async () => page("<head></head>")), fetchPicture: vi.fn() };
    await previewPicture(db, "run-1", source, deps);
    await previewPicture(db, "run-1", source, deps);
    expect(deps.fetchPage).toHaveBeenCalledTimes(1);
  });
});

describe("competitorLogo", () => {
  const site = "https://meetgeek.ai/";
  const html = `<head><link rel="apple-touch-icon" href="/apple.png" sizes="180x180"><link rel="icon" href="/icon-192.png" sizes="192x192"></head>`;

  it("downloads the app icon first, allowing ICO but never SVG, and records the reads", async () => {
    const deps: PreviewDeps = { fetchPage: vi.fn(async () => ({ ...page(html), url: site, finalUrl: site })), fetchPicture: vi.fn(async () => picture) };
    expect(await competitorLogo(db, "run-1", site, deps)).toEqual({ type: "image/png", bytes: picture.bytes });
    expect(deps.fetchPicture).toHaveBeenCalledWith("https://meetgeek.ai/apple.png", expect.objectContaining({ allowedTypes: expect.arrayContaining(["image/x-icon"]) }));
    expect(deps.fetchPicture).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ allowedTypes: expect.not.arrayContaining(["image/svg+xml"]) }));
    expect((await new UsageRecorder(db).listRun("run-1")).map((r) => r.step)).toEqual(["competitor_logo", "competitor_logo"]);
  });

  it("tries the next address when one fails", async () => {
    const fetchPicture = vi
      .fn<PreviewDeps["fetchPicture"]>()
      .mockRejectedValueOnce(new Error("404"))
      .mockResolvedValueOnce(picture);
    const deps: PreviewDeps = { fetchPage: vi.fn(async () => ({ ...page(html), url: site, finalUrl: site })), fetchPicture };
    expect(await competitorLogo(db, "run-1", site, deps)).not.toBeNull();
    expect(fetchPicture.mock.calls.map((c) => c[0])).toEqual(["https://meetgeek.ai/apple.png", "https://meetgeek.ai/icon-192.png"]);
  });

  it("gives no logo when the site cannot be read, and remembers that", async () => {
    const deps: PreviewDeps = {
      fetchPage: vi.fn(async () => {
        throw new BlockedUrlError("private address");
      }),
      fetchPicture: vi.fn(),
    };
    expect(await competitorLogo(db, "run-1", site, deps)).toBeNull();
    expect(await competitorLogo(db, "run-1", site, deps)).toBeNull();
    expect(deps.fetchPage).toHaveBeenCalledTimes(1);
  });

  it("answers an ICO logo, which pictureResponse accepts", () => {
    expect(pictureResponse({ type: "image/x-icon", bytes: new Uint8Array([0]) }).status).toBe(200);
  });
});
