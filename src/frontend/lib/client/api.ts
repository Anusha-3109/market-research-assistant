import type { AskAnswer } from "@/backend/agent/ask";
import type { Rating } from "@/backend/feedback";
import type { Progress } from "@/backend/agent/progress";
import type { RunFlow } from "@/backend/agent/flow";
import type { Change } from "@/backend/report/changes";
import type { Comparison } from "@/backend/report/compare";
import type { Report } from "@/backend/report/schema";
import type { ShareLink } from "@/backend/share/shares";
import type { Note } from "@/backend/notes/notes";
import type { SearchItem } from "@/backend/search/match";
import type { RunSummary, RunView } from "@/backend/agent/runner";
import type { ToolName } from "@/backend/sources/switches";
import type { Lesson } from "@/backend/learning";
import type { UsageBreakdown } from "@/backend/usage/breakdown";
import { browserLanguage, translateServerMessage } from "@/backend/i18n/server-messages";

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
  if (response.status === 401 && !url.startsWith("/api/auth/") && typeof window !== "undefined" && window.location.pathname !== "/sign-in") {
    // The session ended (signed out elsewhere, or expired): sign in again and come back here.
    // A full page load on purpose: this helper has no router, and nothing of the old session should stay in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }
  if (!response.ok) {
    // The server answers in English; shown in the language the page is in.
    const language = browserLanguage();
    const tr = (m: string) => translateServerMessage(m, language);
    throw new ApiError(tr(data.error ?? "Something went wrong. Please try again."), response.status, (data.problems ?? []).map(tr));
  }
  return data as T;
}

/** The account's settings (Settings page): the model for new runs, the language, how Ask answers, temperature and token limit, whether it is the owner, and the tools turned off. */
export interface AccountSettings {
  model: string;
  language: string;
  tone: string;
  length: string;
  temperature: number;
  maxTokens: number | null;
  owner?: boolean;
  /** Tools the owner turned off for every account (Settings, Admin). */
  disabledTools?: ToolName[];
  /** Whether Ask learns from ratings (the owner sets it for every account). */
  learnFromRatings?: boolean;
}

/** Your ratings for a run, and the Length setting your recent ratings suggest. */
export interface RatingsReply {
  ratings: Rating[];
  hint: "short" | "detailed" | null;
  /** What Ask has learned from your ratings (fixed tips), in a fixed order. */
  lessons: Lesson[];
}

export interface AccountInfo {
  user: { id: string; email: string; createdAt: string };
  sessions: number;
  today: { runs: number; costUsd: number };
  limits: { runs: number; costUsd: number };
}

export type RunState = RunView & { progress: Progress; flow: RunFlow | null; working: boolean };

/** What changed since your last saved report on the same research (none when there is no earlier one). */
export interface ChangesReply {
  earlier: { runId: string; createdAt: string; title: string } | null;
  changes: Change[];
}

export type StartRequest = (
  | { mode: "market"; input: { product: string; country: string } }
  | { mode: "deep_dive"; input: { company: string; market: string } }
) & { model?: string };

export const api = {
  listRuns: () => call<{ runs: RunSummary[] }>("/api/runs").then((r) => r.runs),
  start: (request: StartRequest) => call<{ runId: string; warnings: string[] }>("/api/runs", { method: "POST", body: request }),
  run: (id: string) => call<RunState>(`/api/runs/${encodeURIComponent(id)}`),
  resume: (id: string, decision: unknown) => call<{ ok: true }>(`/api/runs/${encodeURIComponent(id)}/resume`, { method: "POST", body: decision }),
  stop: (id: string) => call<{ ok: true }>(`/api/runs/${encodeURIComponent(id)}/stop`, { method: "POST", body: {} }),
  compare: (a: string, b: string) => call<{ a: Report; b: Report; comparison: Comparison }>(`/api/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  shares: (id: string) => call<{ links: ShareLink[] }>(`/api/runs/${encodeURIComponent(id)}/shares`).then((r) => r.links),
  createShare: (id: string, days: number) => call<{ token: string; link: ShareLink }>(`/api/runs/${encodeURIComponent(id)}/shares`, { method: "POST", body: { days } }),
  revokeShare: (id: string, linkId: string) => call<{ ok: true }>(`/api/runs/${encodeURIComponent(id)}/shares`, { method: "DELETE", body: { id: linkId } }),
  searchIndex: () => call<{ items: SearchItem[] }>("/api/search").then((r) => r.items),
  notes: (id: string) => call<{ notes: Note[] }>(`/api/runs/${encodeURIComponent(id)}/notes`).then((r) => r.notes),
  saveNote: (id: string, factId: string, text: string) => call<{ note: Note }>(`/api/runs/${encodeURIComponent(id)}/notes`, { method: "PUT", body: { factId, text } }).then((r) => r.note),
  deleteNote: (id: string, factId: string) => call<{ ok: true }>(`/api/runs/${encodeURIComponent(id)}/notes`, { method: "DELETE", body: { factId } }),
  openShare: (token: string) => call<{ report: Report; expiresAt: string }>(`/api/share/${encodeURIComponent(token)}`),
  changes: (id: string) => call<ChangesReply>(`/api/runs/${encodeURIComponent(id)}/changes`),
  usage: (id: string) => call<UsageBreakdown>(`/api/runs/${encodeURIComponent(id)}/usage`),
  answers: (id: string) => call<{ answers: AskAnswer[] }>(`/api/runs/${encodeURIComponent(id)}/ask`).then((r) => r.answers),
  signIn: (email: string, password: string) => call<{ user: AccountInfo["user"] }>("/api/auth/sign-in", { method: "POST", body: { email, password } }),
  signUp: (email: string, password: string, inviteCode: string) =>
    call<{ user: AccountInfo["user"] }>("/api/auth/sign-up", { method: "POST", body: { email, password, inviteCode } }),
  signOut: (everywhere = false) => call<{ ok: true }>("/api/auth/sign-out", { method: "POST", body: everywhere ? { everywhere } : {} }),
  forgotPassword: (email: string) => call<{ message: string }>("/api/auth/forgot-password", { method: "POST", body: { email } }),
  resetPassword: (token: string, password: string) => call<{ user: AccountInfo["user"] }>("/api/auth/reset-password", { method: "POST", body: { token, password } }),
  account: () => call<AccountInfo>("/api/account"),
  settings: () => call<AccountSettings>("/api/account/settings"),
  saveSettings: (changes: { model?: string; language?: string; tone?: string; length?: string; temperature?: number; maxTokens?: number | null; disabledTools?: ToolName[]; learnFromRatings?: boolean }) => call<AccountSettings>("/api/account/settings", { method: "PATCH", body: changes }),
  changePassword: (currentPassword: string, newPassword: string) => call<{ ok: true }>("/api/account", { method: "PATCH", body: { currentPassword, newPassword } }),
  deleteAccount: (password: string, confirm: string) => call<{ ok: true }>("/api/account", { method: "DELETE", body: { password, confirm } }),
  ratings: (id: string) => call<RatingsReply>(`/api/runs/${encodeURIComponent(id)}/rating`),
  forgetLessons: () => call<{ ok: true }>("/api/account/lessons", { method: "DELETE" }),
  rate: (id: string, body: { target: string; rating: "up" | "down" | null; reasons?: string[]; comment?: string | null }) =>
    call<RatingsReply>(`/api/runs/${encodeURIComponent(id)}/rating`, { method: "PUT", body }),
  ask: (id: string, question: string) => call<AskAnswer>(`/api/runs/${encodeURIComponent(id)}/ask`, { method: "POST", body: { question } }),
};
