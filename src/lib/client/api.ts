import type { AskAnswer } from "@/lib/agent/ask";
import type { Progress } from "@/lib/agent/progress";
import type { RunSummary, RunView } from "@/lib/agent/runner";

/** Calls to the app's own API from the browser. Errors carry the server's plain message. */

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly problems: string[] = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function call<T>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(url, {
    method: init?.method ?? "GET",
    headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string; problems?: string[] };
  if (!response.ok) throw new ApiError(data.error ?? "Something went wrong.", response.status, data.problems ?? []);
  return data as T;
}

export type RunState = RunView & { progress: Progress; working: boolean };

export type StartRequest =
  | { mode: "market"; input: { product: string; country: string } }
  | { mode: "deep_dive"; input: { company: string; market: string } };

export const api = {
  listRuns: () => call<{ runs: RunSummary[] }>("/api/runs").then((r) => r.runs),
  start: (request: StartRequest) => call<{ runId: string; warnings: string[] }>("/api/runs", { method: "POST", body: request }),
  run: (id: string) => call<RunState>(`/api/runs/${encodeURIComponent(id)}`),
  resume: (id: string, decision: unknown) => call<{ ok: true }>(`/api/runs/${encodeURIComponent(id)}/resume`, { method: "POST", body: decision }),
  stop: (id: string) => call<{ ok: true }>(`/api/runs/${encodeURIComponent(id)}/stop`, { method: "POST", body: {} }),
  answers: (id: string) => call<{ answers: AskAnswer[] }>(`/api/runs/${encodeURIComponent(id)}/ask`).then((r) => r.answers),
  ask: (id: string, question: string) => call<AskAnswer>(`/api/runs/${encodeURIComponent(id)}/ask`, { method: "POST", body: { question } }),
};
