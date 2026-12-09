import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CordisClient, organisationQuery, queryTerm, topicQuery } from "@/backend/sources/cordis";
import { recordedFetch, type Recorded } from "@/backend/sources/test-helpers";

// Real CORDIS answers (fetched 2026-12-04), cut down to the fields used.
const fixture = (name: string) => JSON.parse(readFileSync(path.join(__dirname, "fixtures", name), "utf8"));
const searchCerence = fixture("cordis-search-cerence.json");
const projectSounds = fixture("cordis-project-sounds.json");

const noWait = { minIntervalMs: 0, sleep: async () => undefined };

describe("CORDIS queries", () => {
  it("search an organisation by its legal name, also with a legal form after it", () => {
    expect(organisationQuery("Cerence")).toBe(
      "contenttype='project' AND (relations/associations/organization/legalName='Cerence*' OR relations/associations/organization/shortName='Cerence')",
    );
  });

  it("cannot be changed by the text searched for", () => {
    expect(queryTerm("Cerence' OR contenttype='organization")).toBe("Cerence OR contenttype organization");
    expect(organisationQuery("x' OR '1")).not.toContain("' OR '");
    expect(topicQuery(["voice assistant", "car*"])).toBe("contenttype='project' AND 'voice assistant' AND 'car'");
  });

  it("refuse a search with nothing to search for", () => {
    expect(() => topicQuery(["", "'"])).toThrow(/No search words/);
  });
});

describe("CORDIS text", () => {
  it("has HTML codes decoded to plain text", async () => {
    const { decodeEntities } = await import("@/backend/sources/cordis");
    expect(decodeEntities("BANG &amp; OLUFSEN AS")).toBe("BANG & OLUFSEN AS");
    expect(decodeEntities("L&#39;Or&eacute;al &#233;")).toBe("L'Or&eacute;al é"); // an unknown name stays as it is
  });
});

describe("CordisClient", () => {
  const routes: Recorded[] = [
    { match: /^https:\/\/cordis\.europa\.eu\/search\?q=.*Cerence/, body: searchCerence },
    { match: "https://cordis.europa.eu/project/id/956369/en?format=json", body: projectSounds },
    { match: /^https:\/\/cordis\.europa\.eu\/search\?q=.*Nobody/, body: { content: { header: { total: 0 }, hits: [] } } },
    { match: "https://cordis.europa.eu/project/id/1/en?format=json", status: 404, body: "not found" },
  ];

  it("finds the projects an organisation took part in", async () => {
    const calls: string[] = [];
    const client = new CordisClient({ fetchImpl: recordedFetch(routes, calls), ...noWait });
    const projects = await client.projectsOfOrganisation("Cerence");
    expect(projects).toHaveLength(1);
    expect(projects[0]).toMatchObject({
      id: "956369",
      acronym: "SOUNDS",
      startDate: "2021-01-01",
      endDate: "2025-06-30",
      euContribution: 4136039.28,
      url: "https://cordis.europa.eu/project/id/956369",
      organisations: [], // a search hit has no organisations; project() has them
    });
    expect(decodeURIComponent(calls[0])).toContain("legalName='Cerence*' OR relations/associations/organization/shortName='Cerence'");
  });

  it("reads a project with its organisations, roles and EU money", async () => {
    const client = new CordisClient({ fetchImpl: recordedFetch(routes), ...noWait });
    const sounds = await client.project("956369");
    expect(sounds.organisations).toHaveLength(10);
    expect(sounds.organisations.find((o) => o.legalName === "CERENCE GMBH")).toEqual({
      id: expect.any(String),
      legalName: "CERENCE GMBH",
      shortName: expect.anything(),
      country: "DE",
      city: expect.anything(),
      website: null, // CORDIS lists no website for it: matching must not rely on one
      vatNumber: expect.anything(),
      role: "participant",
      euContribution: 252788.4,
      sme: false,
    });
    expect(sounds.organisations.find((o) => o.role === "coordinator")?.legalName).toBe("KATHOLIEKE UNIVERSITEIT LEUVEN");
  });

  it("answers an empty list when nothing is found, and errors plainly otherwise", async () => {
    const client = new CordisClient({ fetchImpl: recordedFetch(routes), ...noWait });
    expect(await client.projectsOfOrganisation("Nobody")).toEqual([]);
    await expect(client.project("1")).rejects.toMatchObject({ provider: "cordis", failure: "not_found" });
    await expect(client.project("../etc")).rejects.toThrow(/not a CORDIS project id/);
    await expect(client.projectsOfOrganisation("ab")).rejects.toThrow(/too short/);
  });

  it("refuses an answer that is not CORDIS JSON", async () => {
    const client = new CordisClient({ fetchImpl: recordedFetch([{ match: /cordis/, body: "<html>maintenance</html>", contentType: "text/html" }]), ...noWait });
    await expect(client.projectsOfOrganisation("Cerence")).rejects.toMatchObject({ provider: "cordis" });
  });

  it("spaces its requests out", async () => {
    let clock = 0;
    const waits: number[] = [];
    const client = new CordisClient({
      fetchImpl: recordedFetch(routes),
      minIntervalMs: 200,
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
    });
    await client.projectsOfOrganisation("Cerence");
    await client.project("956369");
    expect(waits).toEqual([200]);
  });
});
