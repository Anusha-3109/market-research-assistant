import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Sources } from "@/backend/agent/common";
import { emptyEvidence, Evidence, quoteFound } from "@/backend/agent/evidence";
import { findEuFunding, projectText } from "@/backend/agent/eu-funding";
import { toProject, type CordisProject } from "@/backend/sources/cordis";
import type { Fetched } from "@/backend/sources/tools";

const sounds = toProject(JSON.parse(readFileSync(path.join(__dirname, "../sources/fixtures/cordis-project-sounds.json"), "utf8")));
const fetched = <T,>(value: T): Fetched<T> => ({ value, provider: "cordis", fallbacks: [], fromCache: false });

/** CORDIS answers from memory: projects by the start of an organisation's legal name. */
function fakeCordis(projects: CordisProject[], fail: string[] = []): Pick<Sources, "cordisProjectsOf" | "cordisProject"> {
  return {
    async cordisProjectsOf(name: string) {
      if (fail.includes(name)) throw new Error("CORDIS did not answer");
      const hits = projects.filter((p) => p.organisations.some((o) => o.legalName.toLowerCase().startsWith(name.toLowerCase())));
      return fetched(hits.map((p) => ({ ...p, organisations: [] })));
    },
    async cordisProject(id: string) {
      const p = projects.find((x) => x.id === id);
      if (!p) throw new Error("not found");
      return fetched(p);
    },
  };
}

const evidence = () => new Evidence(emptyEvidence(), () => new Date("2026-12-04T10:00:00Z"));

describe("EU funding", () => {
  it("finds a company's EU project, with its money, its role and its partners, quoted from CORDIS", async () => {
    const ev = evidence();
    const { section, notes } = await findEuFunding([{ name: "Cerence Inc.", website: "https://www.cerence.com" }], fakeCordis([sounds]) as Sources, ev);
    expect(section.searched).toEqual(["Cerence Inc."]);
    expect(section.entries).toHaveLength(1);
    const entry = section.entries[0];
    expect(entry).toMatchObject({
      company: "Cerence Inc.",
      organisation: "CERENCE GMBH",
      country: "DE",
      role: "participant",
      euContribution: 252788.4,
      project: { acronym: "SOUNDS", startDate: "2021-01-01", endDate: "2025-06-30", euContribution: 4136039.28 },
    });
    expect(entry.partners).toContain("KATHOLIEKE UNIVERSITEIT LEUVEN");
    expect(entry.partners).not.toContain("CERENCE GMBH");
    expect(entry.fact.claim).toBe("CERENCE GMBH received an EU contribution of 252788.40 EUR in the project SOUNDS");
    // The quote is in the source text the fact cites, and the source is the project's CORDIS page.
    const source = ev.snapshot().sources.find((s) => s.id === entry.fact.sourceIds[0])!;
    expect(source).toMatchObject({ url: "https://cordis.europa.eu/project/id/956369", type: "eu_project" });
    expect(quoteFound(entry.fact.quote, projectText(sounds))).toBe(true);
    expect(notes).toEqual([]);
  });

  it("leaves an unclear match out and says why, and says when nothing is found", async () => {
    const { section, notes } = await findEuFunding([{ name: "Nuance" }, { name: "Tucan.ai" }], fakeCordis([sounds]) as Sources, evidence());
    expect(section.entries).toEqual([]);
    expect(notes[0]).toMatch(/SOUNDS was left out for Nuance: .*only starts with/);
    expect(notes.at(-1)).toBe("No EU-funded projects were found for Nuance, Tucan.ai.");
  });

  it("keeps going when CORDIS fails for one company, and when CORDIS is not there at all", async () => {
    const { section, notes } = await findEuFunding([{ name: "Acme Robotics" }, { name: "Cerence" }], fakeCordis([sounds], ["acme robotics"]) as Sources, evidence());
    expect(section.entries.map((e) => e.organisation)).toEqual(["CERENCE GMBH"]);
    expect(notes[0]).toMatch(/could not be looked up/);

    const none = await findEuFunding([{ name: "Cerence" }], {} as Sources, evidence());
    expect(none.notes).toEqual(["EU funding was not looked up: CORDIS is not available."]);
  });

  it("leaves out a project where the company received no EU money, and says so", async () => {
    for (const money of [0, null]) {
      const unpaid = { ...sounds, organisations: sounds.organisations.map((o) => (o.legalName === "CERENCE GMBH" ? { ...o, euContribution: money } : o)) };
      const { section, notes } = await findEuFunding([{ name: "Cerence" }], fakeCordis([unpaid]) as Sources, evidence());
      expect(section.entries).toEqual([]);
      expect(notes[0]).toBe("EU project SOUNDS was left out for Cerence: CERENCE GMBH received no EU money in it.");
    }
  });

  it("runs after the free-source limits, not after the time or cost limit or Stop", async () => {
    const { euStepAllowed } = await import("@/backend/agent/eu-funding");
    expect(euStepAllowed(null)).toBe(true);
    expect(euStepAllowed("The run stopped at the search limit (30 searches). What was found so far is kept.")).toBe(true);
    expect(euStepAllowed("The run stopped at the page-reading limit (22 pages).")).toBe(true);
    expect(euStepAllowed("The run stopped at the time limit (5 minutes).")).toBe(false);
    expect(euStepAllowed("The run stopped at the cost limit ($0.30).")).toBe(false);
    expect(euStepAllowed("The run was stopped at your request.")).toBe(false);
  });

  it("stops at its limits", async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `Company Number ${i}` }));
    const calls: string[] = [];
    const cordis = {
      async cordisProjectsOf(name: string) {
        calls.push(name);
        return fetched([] as CordisProject[]);
      },
      async cordisProject(): Promise<Fetched<CordisProject>> {
        throw new Error("not used");
      },
    };
    await findEuFunding(many, cordis as unknown as Sources, evidence());
    expect(calls).toHaveLength(8);
  });
});
