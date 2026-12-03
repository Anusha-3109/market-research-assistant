import { THRESHOLDS } from "@/lib/admin/alerts";
import { describe, expect, it } from "vitest";
import { flowDiagram } from "@/components/markavi/how-it-works";
import { limitNotice } from "@/lib/auth/limits";
import { de } from "@/lib/i18n/de";
import { en, type MessageKey } from "@/lib/i18n/en";
import { translateServerMessage } from "@/lib/i18n/server-messages";
import { translate, translator } from "@/lib/i18n/translate";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("the word lists", () => {
  it("have a German text for every English one, with the same placeholders", () => {
    for (const key of Object.keys(en) as MessageKey[]) {
      expect(de[key], key).toBeTruthy();
      expect(placeholders(de[key]), key).toEqual(placeholders(en[key]));
    }
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
  });

  it("fill the alert rules from the shared thresholds, in both languages", () => {
    expect(translate("en", "mon.alert.credits.rule", { ...THRESHOLDS })).toBe("Firecrawl or Tavily below 100 credits");
    expect(translate("de", "mon.alert.spend.rule", { ...THRESHOLDS })).toBe("Modellkosten über $3 an einem Tag");
  });

  it("fill in placeholders, and leave an unknown one visible", () => {
    expect(translate("de", "account.of", { n: 50 })).toBe("von 50");
    expect(translate("en", "review.continueMany", { n: 3 })).toBe("Continue with 3 companies");
    expect(translate("en", "account.of")).toBe("of {n}");
  });

  it("give the daily limit notice in the chosen language", () => {
    const now = new Date("2026-12-02T22:00:00Z");
    expect(limitNotice({ runs: 50, costUsd: 0 }, { runs: 50, costUsd: 1 }, now)?.title).toBe("You've used today's 50 research runs.");
    const german = limitNotice({ runs: 50, costUsd: 0 }, { runs: 50, costUsd: 1 }, now, { runs: true }, translator("de"));
    expect(german?.title).toBe("Sie haben die 50 Recherchen für heute verbraucht.");
    expect(german?.detail).toContain("in 2 h");
  });
});

describe("messages from the server", () => {
  it("are shown in German, also those with a value in them", () => {
    expect(translateServerMessage("Please sign in.", "de")).toBe("Bitte melden Sie sich an.");
    expect(translateServerMessage("Country is missing or too short.", "de")).toBe("Land fehlt oder ist zu kurz.");
    expect(translateServerMessage("Too many wrong tries. Try again in 60 seconds.", "de")).toBe("Zu viele falsche Versuche. Versuchen Sie es in 60 Sekunden erneut.");
    expect(translateServerMessage('"Atlantis" is not in the list of countries the checks know, so the country checks (local web address, language) are limited.', "de")).toContain("„Atlantis“");
  });

  it("stay as they are in English, and when not listed", () => {
    expect(translateServerMessage("Please sign in.", "en")).toBe("Please sign in.");
    expect(translateServerMessage("A message nobody listed.", "de")).toBe("A message nobody listed.");
  });
});

describe("the How it works diagrams", () => {
  it("are Mermaid flowcharts with every step named, in both languages, and quotes that cannot break the syntax", () => {
    for (const language of ["en", "de"] as const) {
      const t = translator(language);
      for (const kind of ["overview", "market", "deep"] as const) {
        const code = flowDiagram(kind, t);
        expect(code.startsWith("flowchart")).toBe(true);
        expect(code).not.toMatch(/how\.[a-z]/); // no key left untranslated
        expect(code).toContain(`"${t("how.flow.approve")}"`);
      }
    }
    const tricky = flowDiagram("overview", () => 'Say "no"');
    expect(tricky).toContain(`"Say 'no'"`);
  });
});
