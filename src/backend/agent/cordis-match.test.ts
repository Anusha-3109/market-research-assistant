import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { distinctive, findInProject, matchOrganisation, nameWords } from "@/backend/agent/cordis-match";
import { toProject, type CordisOrganisation } from "@/backend/sources/cordis";

// The real SOUNDS project from CORDIS (see src/backend/sources/fixtures).
const sounds = toProject(JSON.parse(readFileSync(path.join(__dirname, "../sources/fixtures/cordis-project-sounds.json"), "utf8")));

const org = (legalName: string, website: string | null = null, country = "DE"): CordisOrganisation => ({
  id: "1",
  legalName,
  shortName: null,
  country,
  city: null,
  website,
  vatNumber: null,
  role: "participant",
  euContribution: 1000,
  sme: false,
});

describe("names", () => {
  it("are compared without legal forms and punctuation", () => {
    expect(nameWords("Cerence Inc.")).toEqual(["cerence"]);
    expect(nameWords("CERENCE GMBH")).toEqual(["cerence"]);
    expect(nameWords("Sally AI GmbH")).toEqual(["sally", "ai"]);
    expect(nameWords("tl;dv")).toEqual(["tldv"]);
    expect(nameWords("Tucan.ai")).toEqual(["tucan", "ai"]);
    expect(nameWords("TUCAN AI GMBH")).toEqual(["tucan", "ai"]);
    expect(nameWords("Bang & Olufsen A/S")).toEqual(["bang", "and", "olufsen"]);
    expect(nameWords("Société Générale S.A.")).toEqual(["societe", "generale"]);
  });

  it("are searched for without their legal form", async () => {
    const { searchName } = await import("@/backend/agent/cordis-match");
    expect(searchName("Cerence Inc.")).toBe("cerence");
    expect(searchName("Bang & Olufsen A/S")).toBe("bang and olufsen");
    expect(searchName("CM.com")).toBe("cm com"); // searched for; a match still needs the website (short name)
    expect(searchName("A.B. GmbH")).toBeNull(); // too little left to search for
  });

  it("are distinctive when long enough to stand alone", () => {
    expect(distinctive(["cerence"])).toBe(true);
    expect(distinctive(["sally"])).toBe(false);
    expect(distinctive(["jamie"])).toBe(false);
    expect(distinctive(["bang", "and", "olufsen"])).toBe(true);
    expect(distinctive(["sally", "ai"])).toBe(false); // 7 letters across two words: still too common
  });
});

describe("matching a report company to a CORDIS organisation", () => {
  it("matches Cerence Inc. to CERENCE GMBH in SOUNDS by its distinctive name", () => {
    const found = findInProject({ name: "Cerence Inc.", website: "https://www.cerence.com" }, sounds);
    expect(found).toMatchObject({ status: "match", organisation: { legalName: "CERENCE GMBH", country: "DE", euContribution: 252788.4 } });
  });

  it("matches on the same website, also for a short name, and says which rule decided", () => {
    expect(matchOrganisation({ name: "Sally", website: "https://www.sally.io/de/" }, org("SALLY GMBH", "http://sally.io")).status).toBe("match");
    const fraunhofer = matchOrganisation({ name: "Fraunhofer", website: "https://www.fraunhofer.de" }, org("FRAUNHOFER GESELLSCHAFT ZUR FORDERUNG DER ANGEWANDTEN FORSCHUNG EV", "https://www.fraunhofer.de"));
    expect(fraunhofer).toMatchObject({ status: "match", reason: expect.stringMatching(/starts with the company's name, and it has the same website/) });
  });

  it("leaves a short, common name without a website unclear, never matched", () => {
    const r = matchOrganisation({ name: "Sally AI" }, org("SALLY GMBH"));
    expect(r.status).toBe("unclear");
    expect(r.reason).toMatch(/short name/);
  });

  it("leaves a name that only starts the organisation's name unclear", () => {
    const r = findInProject({ name: "Nuance" }, sounds); // NUANCE COMMUNICATIONS UK LIMITED
    expect(r.status).toBe("unclear");
    expect(r.reason).toMatch(/only starts with/);
  });

  it("does not match a similar name with another website", () => {
    // SPINVOX LIMITED lists nuance.com (bought by Nuance): it is not Nuance by name, and a website alone never makes a match.
    expect(findInProject({ name: "SpinVox", website: "https://www.spinvox.com" }, sounds).status).toBe("unclear");
    expect(matchOrganisation({ name: "Oticon", website: "https://www.oticon.de" }, org("OTICON A/S", "https://www.other.dk", "DK")).status).toBe("unclear");
  });

  it("finds nothing for a company that is not in the project", () => {
    expect(findInProject({ name: "SoundHound AI", website: "https://www.soundhound.com" }, sounds)).toMatchObject({ status: "none", organisation: null });
    expect(findInProject({ name: "Fraunhofer IIS" }, sounds).status).toBe("none"); // "Fraunhofer IIS" is not the start of the Gesellschaft's legal name
  });

  it("matches a short name by the organisation's short name and the report's country (BMW in Germany)", () => {
    // BMW's real CORDIS record: no website, the legal name in full, the short name "BMW GROUP".
    const bmw = { ...org("BAYERISCHE MOTOREN WERKE AKTIENGESELLSCHAFT", null, "DE"), shortName: "BMW GROUP" };
    expect(matchOrganisation({ name: "BMW", website: "https://bmw.de/", country: "DE" }, bmw)).toMatchObject({
      status: "match",
      reason: expect.stringMatching(/the same name, in the report's country \(DE\)/),
    });
  });

  it("keeps a short name unclear in another country, or without a report country", () => {
    const bmwUk = { ...org("BMW (UK) MANUFACTURING LIMITED", null, "UK"), shortName: "BMW" };
    expect(matchOrganisation({ name: "BMW", country: "DE" }, bmwUk).status).toBe("unclear");
    const bmw = { ...org("BAYERISCHE MOTOREN WERKE AKTIENGESELLSCHAFT", null, "DE"), shortName: "BMW GROUP" };
    expect(matchOrganisation({ name: "BMW" }, bmw).status).toBe("unclear"); // a deep-dive has no report country
  });

  it("does not let the country confirm a name that only starts the organisation's", () => {
    expect(matchOrganisation({ name: "Sally", country: "DE" }, org("SALLY RESEARCH INSTITUTE", null, "DE")).status).toBe("unclear");
  });

  it("knows the country codes CORDIS uses", async () => {
    const { cordisCountryCode } = await import("@/backend/agent/countries");
    expect(cordisCountryCode("Germany")).toBe("DE");
    expect(cordisCountryCode("Netherlands")).toBe("NL");
    expect(cordisCountryCode("United Kingdom")).toBe("UK");
    expect(cordisCountryCode("Greece")).toBe("EL");
    expect(cordisCountryCode("Atlantis")).toBeNull();
  });

  it("matches a long legal name given in full", () => {
    expect(findInProject({ name: "Bang & Olufsen" }, sounds)).toMatchObject({ status: "match", organisation: { legalName: "BANG & OLUFSEN AS" } });
  });
});
