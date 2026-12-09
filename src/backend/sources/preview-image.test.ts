import { describe, expect, it } from "vitest";
import { absolutePicture, findLogoCandidates, findPreviewImage } from "./preview-image";

const page = "https://example.com/products/meeting-notes";

describe("findPreviewImage", () => {
  it("finds og:image and makes it absolute", () => {
    const html = `<html><head><meta property="og:image" content="/img/card.png"></head><body></body></html>`;
    expect(findPreviewImage(html, page)).toBe("https://example.com/img/card.png");
  });

  it("prefers og:image over twitter:image, in any attribute order and quoting", () => {
    const html = `<head><meta content='https://cdn.example.com/t.jpg' name='twitter:image'><meta content="https://cdn.example.com/o.jpg" property="og:image"></head>`;
    expect(findPreviewImage(html, page)).toBe("https://cdn.example.com/o.jpg");
  });

  it("falls back to twitter:image, then link rel=image_src", () => {
    expect(findPreviewImage(`<head><meta name="twitter:image" content="https://x.example/t.jpg"></head>`, page)).toBe("https://x.example/t.jpg");
    expect(findPreviewImage(`<head><link rel="image_src" href="pic.webp"></head>`, page)).toBe("https://example.com/products/pic.webp");
  });

  it("decodes entities in the address", () => {
    const html = `<head><meta property="og:image" content="https://example.com/i.png?w=600&amp;h=300"></head>`;
    expect(findPreviewImage(html, page)).toBe("https://example.com/i.png?w=600&h=300");
  });

  it("ignores tags in the body and pages with no picture", () => {
    expect(findPreviewImage(`<head><title>x</title></head><body><meta property="og:image" content="/late.png"></body>`, page)).toBeNull();
    expect(findPreviewImage(`<p>no head at all</p>`, page)).toBeNull();
  });

  it("refuses a picture that is not plain http or https", () => {
    expect(findPreviewImage(`<head><meta property="og:image" content="javascript:alert(1)"></head>`, page)).toBeNull();
    expect(findPreviewImage(`<head><meta property="og:image" content="data:image/png;base64,AAAA"></head>`, page)).toBeNull();
  });
});

describe("absolutePicture", () => {
  it("refuses addresses with a user name or password", () => {
    expect(absolutePicture("https://user:pw@example.com/a.png", page)).toBeNull();
  });

  it("refuses empty and broken addresses", () => {
    expect(absolutePicture("", page)).toBeNull();
    expect(absolutePicture("http://[broken", page)).toBeNull();
  });
});

describe("findLogoCandidates", () => {
  const page = "https://meetgeek.ai/de/";
  const head = (links: string) => `<html><head>${links}</head><body><link rel="icon" href="/late.png" sizes="512x512"></body></html>`;

  it("puts the largest app icon first, then large site icons, then the share picture", () => {
    const html = head(
      `<link rel="icon" href="/fav-32.png" sizes="32x32">
       <link rel="icon" href="/fav-192.png" sizes="192x192">
       <link rel="apple-touch-icon" href="/apple-120.png" sizes="120x120">
       <link rel="apple-touch-icon-precomposed" href="https://cdn.meetgeek.ai/apple-180.png" sizes="180x180">
       <meta property="og:image" content="/share.jpg">`,
    );
    expect(findLogoCandidates(html, page)).toEqual([
      "https://cdn.meetgeek.ai/apple-180.png",
      "https://meetgeek.ai/apple-120.png",
      "https://meetgeek.ai/fav-192.png",
      "https://meetgeek.ai/share.jpg",
    ]);
  });

  it("skips SVG icons and small icons, and reads only the head", () => {
    const html = head(`<link rel="icon" type="image/svg+xml" href="/logo.svg"><link rel="mask-icon" href="/mask.svg"><link rel="icon" href="/favicon.ico" sizes="16x16">`);
    expect(findLogoCandidates(html, page)).toEqual([]);
  });

  it("keeps a raster site icon of unknown size, made absolute", () => {
    expect(findLogoCandidates(head(`<link rel="shortcut icon" href="img/icon.png">`), page)).toEqual(["https://meetgeek.ai/de/img/icon.png"]);
  });

  it("ignores icon addresses that are not plain http or https", () => {
    expect(findLogoCandidates(head(`<link rel="apple-touch-icon" href="javascript:alert(1)"><link rel="apple-touch-icon" href="data:image/png;base64,AAAA">`), page)).toEqual([]);
  });
});
