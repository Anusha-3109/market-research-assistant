import type { MessageKey, Translate } from "@/backend/i18n/translate";
import type { EuFunding, EuProjectEntry } from "@/backend/report/schema";

/**
 * An EU funding entry as text, in the report's language: the same words on
 * the report page and in the Markdown, PDF and slides downloads.
 */

/** "€252,789" in the locale's number format; whole euros. */
export function euros(amount: number, locale: string): string {
  return `€${Math.round(amount).toLocaleString(locale)}`;
}

/** "2021–2025", "2021–", "" */
export function years(entry: EuProjectEntry): string {
  const from = entry.project.startDate?.slice(0, 4);
  const to = entry.project.endDate?.slice(0, 4);
  return from ? `${from}–${to ?? ""}` : "";
}

export interface EuEntryText {
  /** "SOUNDS: Service-Oriented Ubiquitous Network-Driven Sound (2021–2025)" */
  project: string;
  /** "Cerence Inc. as CERENCE GMBH (DE), participant: €252,788 of the project's €4,136,039 EU funding" */
  line: string;
  /** "Partners: …", or "" */
  partners: string;
}

export function euEntryText(entry: EuProjectEntry, t: Translate, locale: string): EuEntryText {
  const span = years(entry);
  const who = entry.organisation.toLowerCase() === entry.company.toLowerCase() ? entry.company : `${entry.company} ${t("report.euAs", { organisation: entry.organisation })}`;
  const place = entry.country ? ` (${entry.country})` : "";
  const role = t(`report.euRole.${entry.role}` as MessageKey);
  const money =
    entry.euContribution !== null && entry.euContribution > 0
      ? entry.project.euContribution !== null
        ? t("report.euMoney", { amount: euros(entry.euContribution, locale), total: euros(entry.project.euContribution, locale) })
        : euros(entry.euContribution, locale)
      : t("report.euNoMoney");
  return {
    project: `${entry.project.acronym}${entry.project.title ? `: ${entry.project.title}` : ""}${span ? ` (${span})` : ""}`,
    line: `${who}${place}, ${role}: ${money}`,
    partners: entry.partners.length ? t("report.euPartners", { names: entry.partners.join(", ") }) : "",
  };
}

/** The sentence for a report where nothing was found, or null when the section has entries or was never looked up. */
export function euNoneText(section: EuFunding | undefined, t: Translate): string | null {
  if (!section || section.entries.length) return null;
  return section.searched.length ? t("report.euNone", { companies: section.searched.join(", ") }) : null;
}
