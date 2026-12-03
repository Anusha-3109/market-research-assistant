import { THRESHOLDS } from "@/lib/admin/alerts";
import { describe, expect, it } from "vitest";
import { flowDiagram } from "@/components/markavi/how-it-works";
import { limitNotice } from "@/lib/auth/limits";
import { de } from "@/lib/i18n/de";
import { en, type MessageKey } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { fr } from "@/lib/i18n/fr";
import { it as itList } from "@/lib/i18n/it";
import { asLanguage, LANGUAGES, localeOf, NATIVE_NAMES, type Language } from "@/lib/i18n/languages";
import { nl } from "@/lib/i18n/nl";
import { translateServerMessage } from "@/lib/i18n/server-messages";
import { translate, translator } from "@/lib/i18n/translate";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const LISTS = { de, fr, es, it: itList, nl } as const;
const KEYS = Object.keys(en) as MessageKey[];

describe("the word lists", () => {
  it("cover every language in the menu", () => {
    expect(Object.keys(LISTS).sort()).toEqual(LANGUAGES.filter((l) => l !== "en").sort());
  });

  it.each(Object.entries(LISTS))("have a %s text for every English one, with the same placeholders", (_, list) => {
    for (const key of KEYS) {
      expect(list[key], key).toBeTruthy();
      expect(placeholders(list[key]), key).toEqual(placeholders(en[key]));
    }
    expect(Object.keys(list).sort()).toEqual([...KEYS].sort());
  });

  it.each(Object.entries(LISTS))("leave few %s texts as in English (only names such as PDF or Firecrawl)", (_, list) => {
    const same = KEYS.filter((k) => list[k] === en[k]);
    expect(same.length / KEYS.length).toBeLessThan(0.08);
  });

  it.each(Object.entries(LISTS))("start the %s download counts with the number (the slides show it large)", (_, list) => {
    for (const key of KEYS.filter((k) => k.startsWith("export.count."))) expect(list[key], key).toMatch(/^\{(n|found)\}/);
  });

  it("give dates and numbers in each language's own form", () => {
    expect(LANGUAGES.map(localeOf)).toEqual(["en-GB", "de-DE", "fr-FR", "es-ES", "it-IT", "nl-NL"]);
    const day = (l: Language) => new Date("2026-12-03T12:00:00Z").toLocaleDateString(localeOf(l), { day: "numeric", month: "short", timeZone: "UTC" });
    expect(day("en")).toBe("3 Dec");
    expect(day("fr")).toMatch(/^3 déc/);
    expect((1234.5).toLocaleString(localeOf("de"))).toBe("1.234,5");
    expect((1234.5).toLocaleString(localeOf("en"))).toBe("1,234.5");
  });

  it("name each language in itself in the menu, and in the page's language in sentences", () => {
    expect(NATIVE_NAMES.fr).toBe("Français");
    expect(translate("de", "start.writtenIn", { language: translate("de", "lang.name.fr") })).toContain("Französisch");
    expect(asLanguage("xx")).toBe("en");
    expect(asLanguage("nl")).toBe("nl");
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

  it("are shown in every other language too", () => {
    for (const language of LANGUAGES.filter((l) => l !== "en")) {
      expect(translateServerMessage("Please sign in.", language), language).toBe(translate(language, "srv.signIn"));
      expect(translateServerMessage("Product is too long (at most 100 characters).", language), language).toContain("100");
    }
  });

  it("stay as they are in English, and when not listed", () => {
    expect(translateServerMessage("Please sign in.", "en")).toBe("Please sign in.");
    expect(translateServerMessage("A message nobody listed.", "de")).toBe("A message nobody listed.");
  });
});

describe("the How it works diagrams", () => {
  it("are Mermaid flowcharts with every step named, in both languages, and quotes that cannot break the syntax", () => {
    for (const language of LANGUAGES) {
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
