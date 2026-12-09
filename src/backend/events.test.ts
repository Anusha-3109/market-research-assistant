import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/backend/db";
import { flushEvents, listEvents, noteEvent, recordEvent, refusalReasons } from "@/backend/events";
import { setLogWriterForTests } from "@/backend/log";

let lines: string[] = [];
beforeEach(() => {
  lines = [];
  setLogWriterForTests({ out: (l) => lines.push(l), err: (l) => lines.push(l) });
});
afterEach(() => setLogWriterForTests(undefined));

describe("app events", () => {
  it("are saved and logged, the account only as a tag, newest first", async () => {
    const db = await openDatabase(":memory:");
    await recordEvent(db, { level: "info", event: "input.refused", message: "Refused", userId: "u1", detail: { route: "runs", reasons: ["instructions"] } }, new Date("2026-12-03T10:00:00Z"));
    await recordEvent(db, { level: "error", event: "api.error", message: "Failed for a@b.de" }, new Date("2026-12-03T11:00:00Z"));
    const events = await listEvents(db);
    expect(events.map((e) => e.event)).toEqual(["api.error", "input.refused"]);
    expect(events[0].message).toBe("Failed for [email]");
    expect(events[1]).toMatchObject({ level: "info", detail: { route: "runs", reasons: ["instructions"] } });
    expect(events[1].account).toMatch(/^a_/);
    expect(events[1].account).not.toContain("u1");
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0])).toMatchObject({ severity: "INFO", event: "input.refused", route: "runs" });
  });

  it("older than 400 days are removed", async () => {
    const db = await openDatabase(":memory:");
    await recordEvent(db, { level: "warn", event: "limit.hit", message: "old" }, new Date("2025-01-01T00:00:00Z"));
    await recordEvent(db, { level: "warn", event: "limit.hit", message: "new" }, new Date("2026-12-03T00:00:00Z"));
    expect((await listEvents(db)).map((e) => e.message)).toEqual(["new"]);
  });

  it("noted without waiting are saved, and a failed save is only logged", async () => {
    const db = await openDatabase(":memory:");
    noteEvent(Promise.resolve(db), { level: "warn", event: "limit.hit", message: "Limit" });
    noteEvent(Promise.reject(new Error("no database")), { level: "warn", event: "limit.hit", message: "Lost" });
    await flushEvents();
    expect((await listEvents(db)).map((e) => e.message)).toEqual(["Limit"]);
    expect(lines.some((l) => l.includes("event.unsaved"))).toBe(true);
  });

  it("name why input was refused, from the check's messages", () => {
    expect(
      refusalReasons([
        "Product looks like instructions rather than a name.",
        "Country is missing or too short.",
        "Market should be a name, not a web address.",
        'Add the company\'s stock ticker, for example "Cerence (CRNC)".',
        "Something else.",
      ]),
    ).toEqual(["instructions", "length", "web_address", "no_ticker", "other"]);
  });
});
