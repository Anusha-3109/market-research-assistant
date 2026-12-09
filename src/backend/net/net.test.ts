import { describe, expect, it } from "vitest";
import { isBlockedAddress } from "@/backend/net/ip";
import { assertPublicUrl, BlockedUrlError, FetchLimitError, guardedLookup, safeFetch, type FetchImpl } from "@/backend/net/safe-fetch";

describe("isBlockedAddress", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254",
    "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "ff02::1",
  ])("blocks %s", (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each(["8.8.8.8", "172.32.0.1", "93.184.216.34", "2606:4700::1111", "::ffff:8.8.8.8"])("allows %s", (address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });

  it("refuses anything that is not an IP address", () => {
    expect(isBlockedAddress("example.com")).toBe(true);
  });
});

describe("assertPublicUrl", () => {
  it.each([
    ["file:///etc/passwd", /Only http and https/],
    ["http://localhost:3000/api", /local address/],
    ["http://127.0.0.1/", /private or reserved/],
    ["http://[::1]/", /private or reserved/],
    ["http://169.254.169.254/latest/meta-data", /private or reserved/],
    ["https://user:pass@example.com/", /user name or password/],
    ["not a url", /not a valid URL/],
  ])("refuses %s", (url, message) => {
    expect(() => assertPublicUrl(url)).toThrow(message);
  });

  it("accepts a public https address", () => {
    expect(assertPublicUrl("https://www.sec.gov/files/company_tickers.json").hostname).toBe("www.sec.gov");
  });
});

describe("guardedLookup (the check made at connection time)", () => {
  const resolver = (address: string, family = 4) =>
    ((_host: string, _opts: unknown, cb: (e: null, a: { address: string; family: number }[]) => void) =>
      cb(null, [{ address, family }])) as never;

  it("refuses a name that resolves to a private address", async () => {
    const lookup = guardedLookup(resolver("10.0.0.5"));
    const error = await new Promise((resolve) => lookup("evil.example", {}, (err) => resolve(err)));
    expect(error).toBeInstanceOf(BlockedUrlError);
    expect(String(error)).toMatch(/10\.0\.0\.5/);
  });

  it("refuses a name that resolves to IPv6 loopback", async () => {
    const lookup = guardedLookup(resolver("::1", 6));
    const error = await new Promise((resolve) => lookup("evil.example", { all: true }, (err) => resolve(err)));
    expect(error).toBeInstanceOf(BlockedUrlError);
  });

  it("passes a public address through, in both callback forms", async () => {
    const lookup = guardedLookup(resolver("93.184.216.34"));
    const single = await new Promise((resolve) => lookup("example.com", {}, (_e, address) => resolve(address)));
    const all = await new Promise((resolve) => lookup("example.com", { all: true }, (_e, address) => resolve(address)));
    expect(single).toBe("93.184.216.34");
    expect(all).toEqual([{ address: "93.184.216.34", family: 4 }]);
  });
});

function respond(body: string, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(body, { status: init.status ?? 200, headers: { "content-type": "text/html", ...init.headers } });
}

describe("safeFetch", () => {
  it("reads a page", async () => {
    const fetchImpl: FetchImpl = async () => respond("<p>hello</p>");
    const result = await safeFetch("https://example.com/", {}, fetchImpl);
    expect(result).toMatchObject({ status: 200, contentType: "text/html", text: "<p>hello</p>", finalUrl: "https://example.com/" });
  });

  it("follows a redirect and checks the new address", async () => {
    const seen: string[] = [];
    const fetchImpl: FetchImpl = async (url) => {
      seen.push(url);
      return url.includes("/old") ? respond("", { status: 301, headers: { location: "/new" } }) : respond("moved");
    };
    const result = await safeFetch("https://example.com/old", {}, fetchImpl);
    expect(seen).toEqual(["https://example.com/old", "https://example.com/new"]);
    expect(result.finalUrl).toBe("https://example.com/new");
  });

  it("refuses a redirect to a private address", async () => {
    const fetchImpl: FetchImpl = async () => respond("", { status: 302, headers: { location: "http://169.254.169.254/" } });
    await expect(safeFetch("https://example.com/", {}, fetchImpl)).rejects.toThrow(BlockedUrlError);
  });

  it("stops after too many redirects", async () => {
    const fetchImpl: FetchImpl = async () => respond("", { status: 302, headers: { location: "/again" } });
    await expect(safeFetch("https://example.com/", { maxRedirects: 2 }, fetchImpl)).rejects.toThrow(/More than 2 redirects/);
  });

  it("refuses a page that is too large, by header and while reading", async () => {
    const big = "x".repeat(2000);
    const declared: FetchImpl = async () => respond(big, { headers: { "content-length": "2000" } });
    const undeclared: FetchImpl = async () => respond(big);
    await expect(safeFetch("https://example.com/", { maxBytes: 1000 }, declared)).rejects.toThrow(FetchLimitError);
    await expect(safeFetch("https://example.com/", { maxBytes: 1000 }, undeclared)).rejects.toThrow(/larger than/);
  });

  it("refuses content types that are not text", async () => {
    const fetchImpl: FetchImpl = async () => respond("binary", { headers: { "content-type": "application/octet-stream" } });
    await expect(safeFetch("https://example.com/file", {}, fetchImpl)).rejects.toThrow(/not read/);
  });

  it("reports a blocked address found during connection as BlockedUrlError", async () => {
    const fetchImpl: FetchImpl = async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: new BlockedUrlError("evil.example resolves to 10.0.0.5") });
    };
    await expect(safeFetch("https://evil.example/", {}, fetchImpl)).rejects.toThrow(BlockedUrlError);
  });
});
