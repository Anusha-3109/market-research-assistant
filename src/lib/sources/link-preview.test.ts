import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "@/lib/db";
import { setLogWriterForTests } from "@/lib/log";
import { BlockedUrlError } from "@/lib/net/safe-fetch";
import type { Source } from "@/lib/report/schema";
import { clearPreviewCacheForTests, pictureResponse, previewPicture, type PreviewDeps } from "@/lib/sources/link-preview";
import { UsageRecorder } from "@/lib/usage/recorder";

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
