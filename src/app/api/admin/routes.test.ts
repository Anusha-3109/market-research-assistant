import type { Client } from "@libsql/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResearchRunner } from "@/backend/agent/runner";
import { setCreditReadersForTests } from "@/backend/admin/services";
import { Accounts } from "@/backend/auth/accounts";
import { LogMailer } from "@/backend/auth/email";
import { openDatabase } from "@/backend/db";
import { flushEvents } from "@/backend/events";
import { setLogWriterForTests } from "@/backend/log";
import { setAppForTests } from "@/backend/server/app";
import { GET as status } from "../status/route";
import { GET as analytics } from "./analytics/route";
import { GET as dashboard } from "./dashboard/route";
import { GET as monitoring } from "./monitoring/route";

// The routes ask Next to run at request time; outside a request there is nothing to wait for.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => undefined }));


let db: Client;
let ownerToken: string;
let otherToken: string;

beforeEach(async () => {
  // No credits are read from the real services in tests.
  setCreditReadersForTests({ firecrawl: async () => 400, tavily: async () => 800 });
  setLogWriterForTests({ out: () => undefined, err: () => undefined });
  db = await openDatabase(":memory:");
  const accounts = new Accounts(db, { inviteCode: "join" });
  const owner = await accounts.signUp("owner@example.com", "correct horse battery", undefined);
  const other = await accounts.signUp("other@example.com", "blue kettle morning walk", "join");
  ownerToken = (await accounts.createSession(owner.id)).token;
  otherToken = (await accounts.createSession(other.id)).token;
  setAppForTests({
    runner: new ResearchRunner({ db }),
    db: async () => db,
    askModel: async () => {
      throw new Error("not used");
    },
    settings: () => ({ dailyRuns: 5, dailyCostUsd: 1, appUrl: "http://localhost:3000" }),
    mailer: () => new LogMailer(() => undefined),
  });
});
afterEach(async () => {
  await flushEvents();
  setAppForTests(undefined);
  setLogWriterForTests(undefined);
  setCreditReadersForTests(undefined);
});

const get = (url: string, token?: string) => new Request(`http://local${url}`, { headers: token ? { cookie: `markavi_session=${token}` } : {} });

describe("GET /api/status", () => {
  it("says only ok without signing in, and to other accounts", async () => {
    for (const token of [undefined, otherToken]) {
      const response = await status(get("/api/status", token));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: "ok" });
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("adds the details for the owner, never a key", async () => {
    const response = await status(get("/api/status", ownerToken));
    const body = (await response.json()) as { status: string; health: { database: { ok: boolean }; services: { firecrawl: { creditsLeft: number | null } } } };
    expect(body.status).toBe("ok");
    expect(body.health.database.ok).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/sk-|fc-|tvly-|@example/);
  });

  it("answers 503 when the database is down", async () => {
    setAppForTests({
      runner: new ResearchRunner({ db }),
      db: async () => ({ execute: async () => Promise.reject(new Error("down")) }) as unknown as Client,
      askModel: async () => {
        throw new Error("not used");
      },
      settings: () => ({ dailyRuns: 5, dailyCostUsd: 1, appUrl: "http://localhost:3000" }),
      mailer: () => new LogMailer(() => undefined),
    });
    const response = await status(get("/api/status"));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "down" });
  });
});

describe("the owner's admin routes", () => {
  it("give the dashboard for a time range, and refuse another range", async () => {
    const response = await dashboard(get("/api/admin/dashboard?range=7", ownerToken));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { dashboard: { range: number; buckets: unknown[] }; services: { tavily: { keySet: boolean } } };
    expect(body.dashboard.range).toBe(7);
    expect(body.dashboard.buckets).toHaveLength(7);
    expect(typeof body.services.tavily.keySet).toBe("boolean"); // whether a key is set, never the key
    expect((await dashboard(get("/api/admin/dashboard?range=12", ownerToken))).status).toBe(400);
  });

  it("give the analytics for a time range, and refuse another range", async () => {
    const response = await analytics(get("/api/admin/analytics?range=90", ownerToken));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { analytics: { range: number; funnel: { started: number } } };
    expect(body.analytics.range).toBe(90);
    expect(typeof body.analytics.funnel.started).toBe("number");
    expect((await analytics(get("/api/admin/analytics?range=0", ownerToken))).status).toBe(400);
  });

  it("give the monitoring view", async () => {
    const response = await monitoring(get("/api/admin/monitoring", ownerToken));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { health: { ok: boolean }; events: unknown[]; last24: { errors: number } };
    expect(body.health.ok).toBe(true);
    expect(body.last24.errors).toBe(0);
  });

  it("answer 404 to another account and 404 without signing in", async () => {
    for (const token of [otherToken, undefined]) {
      expect((await dashboard(get("/api/admin/dashboard?range=30", token))).status).toBe(404);
      expect((await monitoring(get("/api/admin/monitoring", token))).status).toBe(404);
      expect((await analytics(get("/api/admin/analytics?range=30", token))).status).toBe(404);
    }
  });
});
