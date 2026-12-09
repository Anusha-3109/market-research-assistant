import type { Client } from "@libsql/client";
import { MemorySaver } from "@langchain/langgraph";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ResearchRunner } from "@/backend/agent/runner";
import { ScriptedModel } from "@/backend/agent/test-fakes";
import type { Email, Mailer } from "@/backend/auth/email";
import { openDatabase } from "@/backend/db";
import { setAppForTests } from "@/backend/server/app";
import { GET as health } from "../health/route";
import { POST as forgotPassword } from "../auth/forgot-password/route";
import { POST as resetPassword } from "../auth/reset-password/route";
import { POST as signIn } from "../auth/sign-in/route";
import { POST as signOut } from "../auth/sign-out/route";
import { POST as signUp } from "../auth/sign-up/route";
import { DELETE as deleteAccount, GET as getAccount, PATCH as changePassword } from "./route";
import { GET as getSettings, PATCH as saveSettings } from "./settings/route";

const PASSWORD = "correct horse battery";
let db: Client;
let sent: Email[];

/** Keeps the emails instead of sending them. */
const fakeMailer: Mailer = { sends: true, send: async (email) => void sent.push(email) };

beforeEach(async () => {
  db = await openDatabase(":memory:");
  sent = [];
  setAppForTests({
    runner: new ResearchRunner({ db, checkpointer: new MemorySaver() }),
    db: async () => db,
    askModel: async () => new ScriptedModel({}),
    settings: () => ({ inviteCode: "join-markavi-2026", dailyRuns: 10, dailyCostUsd: 1, appUrl: "https://markavi.example" }),
    mailer: () => fakeMailer,
  });
});
afterEach(() => setAppForTests(undefined));

const request = (method: string, body: unknown, cookie = "", url = "http://local/api") =>
  new Request(url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: cookie ? { cookie } : {} });

/** "markavi_session=..." from a Set-Cookie answer. */
const cookieFrom = (response: Response) => (response.headers.get("set-cookie") ?? "").split(";")[0];

async function signedUp() {
  const response = await signUp(request("POST", { email: "owner@example.com", password: PASSWORD, inviteCode: "join-markavi-2026" }));
  expect(response.status).toBe(201);
  return cookieFrom(response);
}

describe("sign up and sign in", () => {
  it("sets an HTTP-only, same-site session cookie; Secure over https", async () => {
    const response = await signUp(request("POST", { email: "owner@example.com", password: PASSWORD, inviteCode: "join-markavi-2026" }, "", "https://markavi.test/api"));
    const setCookie = response.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/^markavi_session=[\w-]{43};/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Secure");
    const local = await signIn(request("POST", { email: "owner@example.com", password: PASSWORD }));
    expect(local.headers.get("set-cookie")).not.toContain("Secure");
  });

  it("refuses a wrong invite code and a wrong password without a cookie", async () => {
    await signedUp();
    const bad = await signUp(request("POST", { email: "second@example.com", password: PASSWORD, inviteCode: "guess" }));
    expect(bad.status).toBe(403);
    expect(bad.headers.get("set-cookie")).toBeNull();
    const wrong = await signIn(request("POST", { email: "owner@example.com", password: "wrong password!" }));
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("set-cookie")).toBeNull();
  });

  it("shows plain problems for a weak password, and never returns the password hash", async () => {
    const weak = await signUp(request("POST", { email: "owner@example.com", password: "short", inviteCode: "join-markavi-2026" }));
    expect(weak.status).toBe(400);
    expect(((await weak.json()) as { problems: string[] }).problems).toEqual(["Use a password of at least 12 characters."]);
    const cookie = await signedUp();
    const text = await (await getAccount(request("GET", undefined, cookie))).text();
    expect(text).toContain("owner@example.com");
    expect(text).not.toContain("scrypt");
  });

  it("refuses a sign-in form posted from another website", async () => {
    await signedUp();
    const cross = new Request("http://local/api", {
      method: "POST",
      body: JSON.stringify({ email: "owner@example.com", password: PASSWORD }),
      headers: { origin: "https://evil.test", host: "local" },
    });
    expect((await signIn(cross)).status).toBe(403);
  });
});

describe("the account", () => {
  it("shows today's use and limits, and signs out this device", async () => {
    const cookie = await signedUp();
    const body = (await (await getAccount(request("GET", undefined, cookie))).json()) as { sessions: number; today: { runs: number }; limits: { runs: number } };
    expect(body).toMatchObject({ sessions: 1, today: { runs: 0, costUsd: 0 }, limits: { runs: 10, costUsd: 1 } });
    const out = await signOut(request("POST", {}, cookie));
    expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await getAccount(request("GET", undefined, cookie))).status).toBe(401);
  });

  it("changes the password and signs out other devices, keeping this one", async () => {
    const laptop = await signedUp();
    const phone = cookieFrom(await signIn(request("POST", { email: "owner@example.com", password: PASSWORD })));
    expect((await changePassword(request("PATCH", { currentPassword: "wrong password!", newPassword: "a new passphrase" }, laptop))).status).toBe(403);
    expect((await changePassword(request("PATCH", { currentPassword: PASSWORD, newPassword: "a new passphrase" }, laptop))).status).toBe(200);
    expect((await getAccount(request("GET", undefined, laptop))).status).toBe(200);
    expect((await getAccount(request("GET", undefined, phone))).status).toBe(401);
  });

  it("signs out everywhere", async () => {
    const laptop = await signedUp();
    const phone = cookieFrom(await signIn(request("POST", { email: "owner@example.com", password: PASSWORD })));
    await signOut(request("POST", { everywhere: true }, phone));
    expect((await getAccount(request("GET", undefined, laptop))).status).toBe(401);
  });

  it("is deleted only with the password and the word DELETE", async () => {
    const cookie = await signedUp();
    expect((await deleteAccount(request("DELETE", { password: PASSWORD }, cookie))).status).toBe(400);
    expect((await deleteAccount(request("DELETE", { password: "wrong password!", confirm: "DELETE" }, cookie))).status).toBe(403);
    const gone = await deleteAccount(request("DELETE", { password: PASSWORD, confirm: "DELETE" }, cookie));
    expect(gone.status).toBe(200);
    expect((await db.execute(`SELECT COUNT(*) AS n FROM users`)).rows[0].n).toBe(0);
    expect((await signIn(request("POST", { email: "owner@example.com", password: PASSWORD }))).status).toBe(401);
  });
});

describe("password reset by email", () => {
  const forgot = (email: string, headers: Record<string, string> = {}) =>
    forgotPassword(new Request("http://local/api", { method: "POST", body: JSON.stringify({ email }), headers }));
  const tokenFrom = (email: Email) => new URL(email.text.match(/https:\/\/\S+/)![0]).searchParams.get("token")!;
  const settle = () => new Promise((r) => setTimeout(r, 10)); // the email is sent after the answer

  it("answers the same for an unknown email, and emails a link only to an account", async () => {
    await signedUp();
    const known = await forgot("owner@example.com");
    const unknown = await forgot("nobody@example.com");
    expect(known.status).toBe(200);
    expect(await known.json()).toEqual(await unknown.json());
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("owner@example.com");
    expect(sent[0].text).toContain("https://markavi.example/reset-password?token=");
  });

  it("builds the link from APP_URL, never from the request's Host header", async () => {
    await signedUp();
    await forgot("owner@example.com", { host: "evil.test", "x-forwarded-host": "evil.test" });
    await settle();
    expect(sent[0].text).not.toContain("evil.test");
  });

  it("sets a new password once, signs out every device, and signs in", async () => {
    const before = await signedUp();
    await forgot("owner@example.com");
    await settle();
    const token = tokenFrom(sent[0]);

    const weak = await resetPassword(request("POST", { token, password: "short" }));
    expect(weak.status).toBe(400); // a weak password does not use up the link
    const done = await resetPassword(request("POST", { token, password: "a brand new passphrase" }));
    expect(done.status).toBe(200);
    expect(done.headers.get("set-cookie")).toMatch(/^markavi_session=/);
    expect((await getAccount(request("GET", undefined, before))).status).toBe(401);
    expect((await signIn(request("POST", { email: "owner@example.com", password: "a brand new passphrase" }))).status).toBe(200);

    const again = await resetPassword(request("POST", { token, password: "yet another passphrase" }));
    expect(again.status).toBe(400);
    expect(((await again.json()) as { error: string }).error).toMatch(/not valid any more/);
  });

  it("refuses a made-up link", async () => {
    await signedUp();
    expect((await resetPassword(request("POST", { token: "made-up", password: "a brand new passphrase" }))).status).toBe(400);
  });

  it("allows 3 requests per email per hour", async () => {
    await signedUp();
    for (let i = 0; i < 3; i++) expect((await forgot("owner@example.com")).status).toBe(200);
    expect((await forgot("owner@example.com")).status).toBe(429);
    expect((await forgot("OWNER@example.com")).status).toBe(429); // the same email in other letters
  });
});

describe("the health check", () => {
  it("needs sign-in, because it spends a little money", async () => {
    expect((await health(request("GET", undefined))).status).toBe(401);
  });
});

describe("account settings", () => {
  it("starts with the recommended model and English, saves a listed model and a language, and keeps the language in a cookie", async () => {
    const cookie = await signedUp();
    const first = await (await getSettings(request("GET", undefined, cookie))).json();
    expect(first).toEqual({ model: "anthropic/claude-haiku-5-5", language: "en", tone: "neutral", length: "balanced", temperature: 0, maxTokens: null, owner: true, disabledTools: [], learnFromRatings: true });

    const saved = await saveSettings(request("PATCH", { model: "openai/gpt-4o-mini", language: "de" }, cookie));
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ model: "openai/gpt-4o-mini", language: "de", tone: "neutral", length: "balanced", temperature: 0, maxTokens: null, disabledTools: [], learnFromRatings: true });
    expect(saved.headers.get("set-cookie")).toMatch(/^markavi_lang=de;/);
    expect((await (await getSettings(request("GET", undefined, cookie))).json()).model).toBe("openai/gpt-4o-mini");
  });

  it("saves how Ask answers without touching the model, the language or the cookie", async () => {
    const cookie = await signedUp();
    const saved = await saveSettings(request("PATCH", { tone: "friendly", length: "detailed" }, cookie));
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ model: "anthropic/claude-haiku-5-5", language: "en", tone: "friendly", length: "detailed", temperature: 0, maxTokens: null, disabledTools: [], learnFromRatings: true });
    expect(saved.headers.get("set-cookie")).toBeNull();
    await saveSettings(request("PATCH", { length: "short" }, cookie));
    expect(await (await getSettings(request("GET", undefined, cookie))).json()).toMatchObject({ tone: "friendly", length: "short" });
  });

  it("lets the owner save temperature and max tokens, and back to the tested values", async () => {
    const cookie = await signedUp();
    const saved = await saveSettings(request("PATCH", { temperature: 0.3, maxTokens: 4000 }, cookie));
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ temperature: 0.3, maxTokens: 4000 });
    await saveSettings(request("PATCH", { temperature: 0, maxTokens: null }, cookie));
    expect(await (await getSettings(request("GET", undefined, cookie))).json()).toMatchObject({ temperature: 0, maxTokens: null });
  });

  it("refuses temperature or max tokens out of range, and from an account that is not the owner", async () => {
    const cookie = await signedUp();
    for (const body of [{ temperature: 1.5 }, { temperature: -0.1 }, { temperature: 0.15 }, { temperature: "0.3" }, { maxTokens: 3000 }, { maxTokens: "4000" }, { maxTokens: 100000 }]) {
      expect((await saveSettings(request("PATCH", body, cookie))).status).toBe(400);
    }
    const other = cookieFrom(await signUp(request("POST", { email: "tester@example.com", password: PASSWORD, inviteCode: "join-markavi-2026" })));
    expect((await saveSettings(request("PATCH", { temperature: 0.5 }, other))).status).toBe(403);
    expect((await saveSettings(request("PATCH", { maxTokens: 2000 }, other))).status).toBe(403);
    expect((await saveSettings(request("PATCH", { tone: "formal" }, other))).status).toBe(200); // other settings still work
  });

  it("lets only the owner turn tools off and learning on or off, for every account, and keeps one search tool on", async () => {
    const cookie = await signedUp();
    const saved = await saveSettings(request("PATCH", { disabledTools: ["sec", "firecrawl"] }, cookie));
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ disabledTools: ["firecrawl", "sec"] });
    const other = cookieFrom(await signUp(request("POST", { email: "tester@example.com", password: PASSWORD, inviteCode: "join-markavi-2026" })));
    expect(await (await getSettings(request("GET", undefined, other))).json()).toMatchObject({ disabledTools: ["firecrawl", "sec"] }); // the same for everyone
    expect((await saveSettings(request("PATCH", { learnFromRatings: false }, other))).status).toBe(403);
    expect((await saveSettings(request("PATCH", { learnFromRatings: false }, cookie))).status).toBe(200);
    expect(await (await getSettings(request("GET", undefined, other))).json()).toMatchObject({ learnFromRatings: false });
    const refused = await saveSettings(request("PATCH", { disabledTools: [] }, other));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: "Only the owner can turn tools on and off." });
    const allOff = await saveSettings(request("PATCH", { disabledTools: ["firecrawl", "serper", "tavily", "free"], tone: "formal" }, cookie));
    expect(allOff.status).toBe(400);
    expect((await allOff.json()).error).toMatch(/at least one/);
    expect((await saveSettings(request("PATCH", { disabledTools: ["wikipedia"] }, cookie))).status).toBe(400);
    const after = await (await getSettings(request("GET", undefined, cookie))).json();
    expect(after).toMatchObject({ disabledTools: ["firecrawl", "sec"], tone: "neutral" }); // nothing from the refused request was saved
  });

  it("refuses a model not on the list, another language, unknown fields, and requests without a session", async () => {
    const cookie = await signedUp();
    for (const body of [{ model: "mistralai/mistral-large-4-0" }, { language: "pl" }, { theme: "dark" }, { tone: "sarcastic" }, { length: "essay" }, { tone: "" }]) {
      expect((await saveSettings(request("PATCH", body, cookie))).status).toBe(400);
    }
    expect((await getSettings(request("GET", undefined))).status).toBe(401);
    expect((await saveSettings(request("PATCH", { language: "de" }))).status).toBe(401);
  });

  it("sends the reset email in the language of the person asking", async () => {
    await signedUp();
    const ask = new Request("http://local/api", { method: "POST", body: JSON.stringify({ email: "owner@example.com" }), headers: { cookie: "markavi_lang=de" } });
    expect((await forgotPassword(ask)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 20)); // the email is sent after answering
    expect(sent[0].subject).toBe("Ihr Markavi-Passwort zurücksetzen");
    expect(sent[0].text).toContain("Der Link funktioniert einmal, für 30 Minuten");
  });
});
