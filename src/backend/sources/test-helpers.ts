import type { FetchImpl } from "@/backend/net/safe-fetch";

/** A recorded response for a URL (or URL prefix), used instead of the network in tests. */
export interface Recorded {
  match: string | RegExp;
  status?: number;
  body: string | object;
  contentType?: string;
}

export function recordedFetch(routes: Recorded[], calls: string[] = []): FetchImpl & typeof fetch {
  const impl = async (input: string | URL | Request, init?: { body?: unknown }) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(init?.body ? `${url} ${String(init.body)}` : url);
    const route = routes.find((r) => (typeof r.match === "string" ? url.startsWith(r.match) : r.match.test(url)));
    if (!route) return new Response("not found", { status: 404, headers: { "content-type": "text/plain" } });
    const body = typeof route.body === "string" ? route.body : JSON.stringify(route.body);
    const contentType = route.contentType ?? (typeof route.body === "string" ? "text/html" : "application/json");
    return new Response(body, { status: route.status ?? 200, headers: { "content-type": contentType } });
  };
  return impl as unknown as FetchImpl & typeof fetch;
}
