import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { isBlockedAddress } from "@/backend/net/ip";

/**
 * Downloads a URL from the open web with these protections:
 *
 * - only http and https, and no user:password in the URL;
 * - the address is checked when the connection is made (inside DNS lookup),
 *   so a name that resolves to a private address is refused even if it
 *   changed since an earlier check;
 * - every redirect is followed by hand and checked again;
 * - a time limit, a size limit and a list of allowed content types.
 */

export class BlockedUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlockedUrlError";
  }
}

export class FetchLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FetchLimitError";
  }
}

export interface SafeFetchOptions {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /** Content types that may be read, e.g. ["text/html"]. Prefix match. */
  allowedTypes?: string[];
  maxRedirects?: number;
}

export interface SafeResponse {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  text: string;
}

export const DEFAULT_TEXT_TYPES = [
  "text/html",
  "text/plain",
  "application/xhtml+xml",
  "application/json",
  "application/xml",
  "text/xml",
  "application/rss+xml",
  "application/atom+xml",
];

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;
type LookupFn = (hostname: string, options: { all?: boolean }, callback: LookupCallback) => void;

/**
 * A DNS lookup that refuses blocked addresses. It runs inside the connection,
 * so the address that is checked is the address that is used.
 */
export function guardedLookup(resolve: LookupFn = dnsLookup as unknown as LookupFn): LookupFn {
  return (hostname, options, callback) => {
    resolve(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, options.all ? [] : "", 0);
      const list = addresses as LookupAddress[];
      const blocked = list.find((a) => isBlockedAddress(a.address));
      if (blocked || list.length === 0) {
        const error = new BlockedUrlError(
          `${hostname} resolves to ${blocked?.address ?? "no address"}, which is a private or reserved address.`,
        ) as unknown as NodeJS.ErrnoException;
        return callback(error, options.all ? [] : "", 0);
      }
      if (options.all) callback(null, list);
      else callback(null, list[0].address, list[0].family);
    });
  };
}

/** Checks a URL before any connection: scheme, credentials, IP literals. */
export function assertPublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BlockedUrlError(`"${raw}" is not a valid URL.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new BlockedUrlError(`Only http and https addresses can be read, not ${url.protocol}`);
  }
  if (url.username || url.password) {
    throw new BlockedUrlError("Addresses with a user name or password are not read.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) {
    throw new BlockedUrlError(`${host} is a local address.`);
  }
  // DNS lookup is skipped for IP literals, so they are checked here.
  if (isIP(host) && isBlockedAddress(host)) {
    throw new BlockedUrlError(`${host} is a private or reserved address.`);
  }
  return url;
}

let sharedAgent: Agent | undefined;
function agent(): Agent {
  sharedAgent ??= new Agent({ connect: { lookup: guardedLookup() as never, timeout: 10_000 } });
  return sharedAgent;
}

export type FetchImpl = (url: string, init: { method: string; headers: Record<string, string>; body?: string; redirect: "manual"; signal: AbortSignal }) => Promise<Response>;

const defaultFetch: FetchImpl = (url, init) =>
  undiciFetch(url, { ...init, dispatcher: agent() }) as unknown as Promise<Response>;

/** A download kept as bytes (a picture), with the same protections as safeFetch. */
export interface SafeBytesResponse {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  bytes: Uint8Array;
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
  fetchImpl: FetchImpl = defaultFetch,
): Promise<SafeResponse> {
  const { bytes, ...rest } = await safeFetchBytes(rawUrl, options, fetchImpl);
  return { ...rest, text: new TextDecoder().decode(bytes) };
}

/** Like safeFetch, but keeps the body as bytes, for a picture. */
export async function safeFetchBytes(
  rawUrl: string,
  options: SafeFetchOptions = {},
  fetchImpl: FetchImpl = defaultFetch,
): Promise<SafeBytesResponse> {
  const {
    method = "GET",
    headers = {},
    body,
    timeoutMs = 20_000,
    maxBytes = 2 * 1024 * 1024,
    allowedTypes = DEFAULT_TEXT_TYPES,
    maxRedirects = 5,
  } = options;
  const signal = AbortSignal.timeout(timeoutMs);

  let current = assertPublicUrl(rawUrl);
  let currentMethod = method;
  let currentBody = body;
  for (let hop = 0; ; hop++) {
    let response: Response;
    try {
      response = await fetchImpl(current.toString(), {
        method: currentMethod,
        headers,
        body: currentBody,
        redirect: "manual",
        signal,
      });
    } catch (error) {
      throw unwrapBlocked(error) ?? error;
    }

    if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
      if (hop >= maxRedirects) throw new FetchLimitError(`More than ${maxRedirects} redirects.`);
      current = assertPublicUrl(new URL(response.headers.get("location")!, current).toString());
      if (response.status !== 307 && response.status !== 308) {
        currentMethod = "GET";
        currentBody = undefined;
      }
      await response.body?.cancel();
      continue;
    }

    const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!allowedTypes.some((type) => contentType.startsWith(type))) {
      await response.body?.cancel();
      throw new FetchLimitError(`Content type "${contentType || "none"}" is not read.`);
    }
    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel();
      throw new FetchLimitError(`The page is larger than ${Math.round(maxBytes / 1024)} KB.`);
    }

    const bytes = await readCapped(response, maxBytes);
    return { url: rawUrl, finalUrl: current.toString(), status: response.status, contentType, bytes };
  }
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new FetchLimitError(`The page is larger than ${Math.round(maxBytes / 1024)} KB.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** undici wraps connection errors; find our BlockedUrlError inside. */
function unwrapBlocked(error: unknown): BlockedUrlError | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if (current instanceof BlockedUrlError) return current;
    if (current instanceof Error && current.name === "BlockedUrlError") return new BlockedUrlError(current.message);
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}
