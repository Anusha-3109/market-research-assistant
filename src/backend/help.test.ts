import { describe, expect, it } from "vitest";
import { exampleFromQuery } from "./help";
import { de } from "./i18n/de";
import { en } from "./i18n/en";

describe("the Help page", () => {
  it("fills the start form only for a known example", () => {
    expect(exampleFromQuery("?example=market")).toEqual({ mode: "market", values: { product: "AI meeting assistant", country: "Germany" } });
    expect(exampleFromQuery("?example=deep_dive")).toEqual({ mode: "deep_dive", values: { company: "Cerence (CRNC)", market: "In-car voice AI" } });
    for (const q of ["", "?example=", "?example=constructor", "?example=__proto__", "?example=<script>", "?other=market"]) {
      expect(exampleFromQuery(q)).toBeNull();
    }
  });

  it("uses only the numbers the page passes in, in both languages", () => {
    const passed = new Set(["runs", "dailyCost", "runCost", "minutes", "questions"]);
    for (const words of [en, de]) {
      const help = Object.entries(words).filter(([k]) => k.startsWith("help."));
      expect(help.length).toBeGreaterThan(20);
      for (const [key, text] of help) {
        for (const [, name] of text.matchAll(/\{(\w+)\}/g)) expect(passed.has(name), `${key} uses {${name}}`).toBe(true);
      }
    }
  });

  it("does not promise what the app does not do (Sprint 3 remembered preferences; this app does not)", () => {
    const all = Object.entries(en).filter(([k]) => k.startsWith("help.")).map(([, v]) => v).join(" ");
    expect(all).not.toMatch(/remembers|preferences/i);
  });
});
