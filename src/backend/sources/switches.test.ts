import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/backend/db";
import { checkSwitches, disabledToolsOf, loadDisabledTools, saveDisabledTools, toolOf, ToolSwitchError } from "./switches";

let db: Client;
beforeEach(async () => {
  db = await openDatabase(":memory:");
});

describe("tool switches", () => {
  it("are all on until the owner turns one off, and are saved once for the whole app", async () => {
    expect(await loadDisabledTools(db)).toEqual([]);
    await saveDisabledTools(db, ["sec", "firecrawl", "sec"]);
    expect(await loadDisabledTools(db)).toEqual(["firecrawl", "sec"]); // once each, in a fixed order
    await saveDisabledTools(db, []);
    expect(await loadDisabledTools(db)).toEqual([]);
  });

  it("keep at least one search tool on, and save nothing otherwise", async () => {
    await saveDisabledTools(db, ["tavily"]);
    await expect(saveDisabledTools(db, ["firecrawl", "serper", "tavily", "free"])).rejects.toBeInstanceOf(ToolSwitchError);
    expect(await loadDisabledTools(db)).toEqual(["tavily"]);
    expect(() => checkSwitches(["firecrawl", "tavily", "sec"])).not.toThrow();
    expect(() => checkSwitches(["firecrawl", "tavily", "free"])).not.toThrow(); // Serper still searches
    expect(toolOf("serper")).toBe("serper");
  });

  it("group the free backups under one switch; Wikipedia has none (the workflows do not use it)", () => {
    expect([toolOf("google_news"), toolOf("duckduckgo"), toolOf("plain_reader")]).toEqual(["free", "free", "free"]);
    expect(toolOf("sec_edgar")).toBe("sec");
    expect(toolOf("wikipedia")).toBeNull();
  });

  it("read a saved list safely: unknown names and broken text are ignored", () => {
    expect(disabledToolsOf('["tavily","wikipedia","x"]')).toEqual(["tavily"]);
    expect(disabledToolsOf("not json")).toEqual([]);
    expect(disabledToolsOf(null)).toEqual([]);
  });
});
