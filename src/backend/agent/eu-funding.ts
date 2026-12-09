import { findInProject, searchName, type CompanyToMatch } from "@/backend/agent/cordis-match";
import type { Sources } from "@/backend/agent/common";
import type { Evidence } from "@/backend/agent/evidence";
import type { EuFunding, EuProjectEntry } from "@/backend/report/schema";
import type { CordisOrganisation, CordisProject } from "@/backend/sources/cordis";

/**
 * The "EU funding" part of a report: for each company in it, the EU-funded
 * research projects it took part in, from CORDIS.
 *
 * Written by code only, no model: the companies are searched by name, each
 * project is read, the company is matched to one of its organisations by the
 * strict rules in cordis-match.ts, and the fact is quoted from the project's
 * CORDIS record. A match that is not certain is left out and listed for the
 * approval to save. CORDIS being down never stops a run: the section then
 * says so in the notes.
 */

/**
 * Whether the EU step runs after the run reached a limit. CORDIS is free, so
 * the search and page limits (which protect paid credits) do not stop it; the
 * time and cost limits and the Stop button do.
 */
export function euStepAllowed(limitHit: string | null): boolean {
  return !limitHit || /the search limit|the page-reading limit/.test(limitHit);
}

export const EU_LIMITS = {
  /** Companies looked up per report. */
  companies: 8,
  /** Projects read per company (the most relevant ones CORDIS returns). */
  projectsPerCompany: 3,
  /** Project records read per report. */
  projectReads: 12,
  partners: 8,
};

const euro = (n: number | null) => (n === null ? null : n.toFixed(2));

/** The text CORDIS gives for a project, as the source a fact is quoted from. */
export function projectText(p: CordisProject): string {
  const lines = [
    `Project ${p.acronym}: ${p.title}`,
    `Start: ${p.startDate ?? "not stated"}. End: ${p.endDate ?? "not stated"}. Status: ${p.status ?? "not stated"}.`,
    `EU contribution to the project: ${euro(p.euContribution) ?? "not stated"} EUR.`,
    ...p.organisations.map(organisationLine),
    "",
    p.objective,
  ];
  return lines.join("\n");
}

function organisationLine(o: CordisOrganisation): string {
  return `${o.legalName} (${o.country ?? "country not stated"}), ${o.role}, EU contribution ${euro(o.euContribution) ?? "not stated"} EUR`;
}

export interface EuFundingResult {
  section: EuFunding;
  /** Left out or not found, in plain words, for the approval to save. */
  notes: string[];
}

export async function findEuFunding(companies: CompanyToMatch[], sources: Sources, evidence: Evidence): Promise<EuFundingResult> {
  const notes: string[] = [];
  const entries: EuProjectEntry[] = [];
  const searched: string[] = [];
  if (!sources.cordisProjectsOf || !sources.cordisProject) return { section: { entries, searched }, notes: ["EU funding was not looked up: CORDIS is not available."] };

  const seen = new Set<string>();
  let reads = 0;
  for (const company of companies.slice(0, EU_LIMITS.companies)) {
    const name = searchName(company.name);
    if (!name) continue;
    searched.push(company.name);
    let projects: CordisProject[];
    try {
      projects = (await sources.cordisProjectsOf(name, EU_LIMITS.projectsPerCompany)).value;
    } catch (error) {
      if ((error as Error).name === "LimitReachedError") throw error;
      notes.push(`EU funding for ${company.name} could not be looked up (CORDIS did not answer).`);
      continue;
    }
    for (const hit of projects) {
      if (reads >= EU_LIMITS.projectReads) break;
      reads++;
      let project: CordisProject;
      try {
        project = (await sources.cordisProject(hit.id)).value;
      } catch (error) {
        if ((error as Error).name === "LimitReachedError") throw error;
        notes.push(`The EU project ${hit.acronym} could not be read.`);
        continue;
      }
      const match = findInProject(company, project);
      if (match.status === "unclear") {
        notes.push(`EU project ${project.acronym} was left out for ${company.name}: ${match.reason}`);
        continue;
      }
      if (match.status !== "match" || !match.organisation) continue;
      const key = `${project.id}:${match.organisation.legalName}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const org = match.organisation;
      // Only projects where the company received EU money are shown: taking part without it says little to a founder
      // (often an unrelated project of a large group). They are listed at the approval to save instead.
      if (!org.euContribution || org.euContribution <= 0) {
        notes.push(`EU project ${project.acronym} was left out for ${company.name}: ${org.legalName} received no EU money in it.`);
        continue;
      }
      const sourceId = evidence.addSource(
        { url: project.url, title: `CORDIS: ${project.acronym} — ${project.title}`.slice(0, 200), text: projectText(project) },
        { type: "eu_project", official: false, publishedAt: project.startDate },
      );
      const claim = `${org.legalName} received an EU contribution of ${euro(org.euContribution)} EUR in the project ${project.acronym}`;
      const fact = evidence.claimFact(claim, sourceId, organisationLine(org));
      if (!fact) continue;
      entries.push({
        company: company.name,
        organisation: org.legalName,
        country: org.country,
        role: org.role,
        project: {
          acronym: project.acronym,
          title: project.title,
          startDate: project.startDate,
          endDate: project.endDate,
          status: project.status,
          euContribution: project.euContribution,
        },
        euContribution: org.euContribution,
        partners: project.organisations
          .filter((o) => o.legalName !== org.legalName)
          .map((o) => o.legalName)
          .slice(0, EU_LIMITS.partners),
        fact,
      });
    }
  }
  if (searched.length && !entries.length) notes.push(`No EU-funded projects were found for ${searched.join(", ")}.`);
  return { section: { entries, searched }, notes };
}
