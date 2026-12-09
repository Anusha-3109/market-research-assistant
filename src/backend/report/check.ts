import {
  reportSchema,
  type Analysis,
  type DeepDiveReport,
  type Derived,
  type Fact,
  type MarketReport,
  type Report,
} from "@/backend/report/schema";

/**
 * Checks a report against the rules in AGENTS.md. Returns every problem it
 * finds (not only the first), each with a code, the place in the report and
 * a message a person can act on. An empty list means the report is valid.
 */

export type IssueCode =
  | "schema"
  | "duplicate_id"
  | "fact_no_source"
  | "unknown_source"
  | "empty_quote"
  | "derived_unknown_input"
  | "analysis_no_basis"
  | "analysis_unknown_ref"
  | "customer_name_not_in_quote"
  | "competitor_unverified"
  | "dropped_without_reason"
  | "price_unknown_competitor"
  | "price_incomplete"
  | "price_not_official";

export interface Issue {
  code: IssueCode;
  path: string;
  message: string;
}

export type CheckResult = { ok: true; report: Report; issues: [] } | { ok: false; issues: Issue[] };

type Item = Fact | Derived | Analysis;

/** Every fact, derived value and analysis item in the report, with its path. */
export function collectItems(value: unknown, path = "body"): { item: Item; path: string }[] {
  if (Array.isArray(value)) {
    return value.flatMap((entry, index) => collectItems(entry, `${path}[${index}]`));
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const own =
      record.kind === "fact" || record.kind === "derived" || record.kind === "analysis"
        ? [{ item: record as unknown as Item, path }]
        : [];
    const nested = Object.entries(record).flatMap(([key, child]) =>
      key === "kind" ? [] : collectItems(child, `${path}.${key}`),
    );
    return [...own, ...nested];
  }
  return [];
}

const normalise = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

export function checkReport(input: unknown): CheckResult {
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        code: "schema",
        path: issue.path.join(".") || "(report)",
        message: issue.message,
      })),
    };
  }
  const report = parsed.data;
  const issues: Issue[] = [];
  const add = (code: IssueCode, path: string, message: string) => issues.push({ code, path, message });

  const sourceIds = new Set<string>();
  report.sources.forEach((source, index) => {
    if (sourceIds.has(source.id)) add("duplicate_id", `sources[${index}]`, `Source ID ${source.id} is used twice.`);
    sourceIds.add(source.id);
  });

  const items = collectItems(report.body);
  const itemIds = new Map<string, Item>();
  for (const { item, path } of items) {
    if (itemIds.has(item.id)) add("duplicate_id", path, `ID ${item.id} is used twice.`);
    itemIds.set(item.id, item);
  }

  for (const { item, path } of items) {
    if (item.kind === "fact") {
      if (item.sourceIds.length === 0) {
        add("fact_no_source", path, `Fact ${item.id} ("${item.claim}") has no source.`);
      }
      for (const id of item.sourceIds) {
        if (!sourceIds.has(id)) add("unknown_source", path, `Fact ${item.id} cites ${id}, which is not in the source list.`);
      }
      if (item.quote.trim() === "") {
        add("empty_quote", path, `Fact ${item.id} has no quote from its source.`);
      }
    } else if (item.kind === "derived") {
      if (item.inputs.length === 0) {
        add("derived_unknown_input", path, `Derived value ${item.id} names no input facts.`);
      }
      for (const id of item.inputs) {
        const input = itemIds.get(id);
        if (!input || input.kind === "analysis") {
          add("derived_unknown_input", path, `Derived value ${item.id} uses ${id}, which is not a fact or derived value in this report.`);
        }
      }
    } else {
      if (item.basedOn.length === 0) {
        add("analysis_no_basis", path, `Analysis ${item.id} does not say which facts it rests on.`);
      }
      for (const id of item.basedOn) {
        const ref = itemIds.get(id);
        if (!ref || ref.kind === "analysis") {
          add("analysis_unknown_ref", path, `Analysis ${item.id} rests on ${id}, which is not a fact or derived value in this report.`);
        }
      }
    }
  }

  if (report.mode === "market") checkMarket(report, add);
  else checkDeepDive(report, add);

  return issues.length === 0 ? { ok: true, report, issues: [] } : { ok: false, issues };
}

type Add = (code: IssueCode, path: string, message: string) => void;

function checkMarket(report: MarketReport, add: Add) {
  const sources = new Map(report.sources.map((s) => [s.id, s]));
  const competitors = new Map(report.body.competitors.map((c) => [c.id, c]));

  report.body.competitors.forEach((c, i) => {
    const path = `body.competitors[${i}]`;
    if (c.included && (!c.sellsProduct || !c.sellsInCountry)) {
      add("competitor_unverified", path, `${c.name} is included, but it is not shown with a source that it sells this product in this country.`);
    }
    if (!c.included && !c.droppedReason?.trim()) {
      add("dropped_without_reason", path, `${c.name} was dropped without a reason.`);
    }
  });

  report.body.prices.forEach((p, i) => {
    const path = `body.prices[${i}]`;
    const competitor = competitors.get(p.competitorId);
    if (!competitor) {
      add("price_unknown_competitor", path, `Price "${p.plan}" belongs to ${p.competitorId}, which is not a competitor in this report.`);
    }
    if (p.status === "found") {
      if (p.amount === null || p.currency === null || p.period === null || p.fact === null) {
        add("price_incomplete", path, `Price "${p.plan}" is marked found but lacks an amount, currency, period or source.`);
      }
      // Prices are read first-hand: every source of a price must be the company's own.
      for (const id of p.fact?.sourceIds ?? []) {
        const source = sources.get(id);
        if (source && !source.official) {
          add("price_not_official", path, `Price "${p.plan}" comes from ${source.site}, not from ${competitor?.name ?? "the company"}'s own website.`);
        }
      }
    } else if (p.status === "on_request") {
      if (p.amount !== null || p.fact === null) {
        add("price_incomplete", path, `Price "${p.plan}" is marked on request but has an amount or no source.`);
      }
      // "On request" is read from the company's own pricing page, like a price.
      for (const id of p.fact?.sourceIds ?? []) {
        const source = sources.get(id);
        if (source && !source.official) {
          add("price_not_official", path, `Price "${p.plan}" is marked on request from ${source.site}, not from ${competitor?.name ?? "the company"}'s own website.`);
        }
      }
    } else if (p.amount !== null) {
      add("price_incomplete", path, `Price "${p.plan}" is marked not found but has an amount.`);
    }
  });
}

function checkDeepDive(report: DeepDiveReport, add: Add) {
  report.body.customerWins.forEach((win, i) => {
    if (win.customerName === null) return;
    if (!normalise(win.fact.quote).includes(normalise(win.customerName))) {
      add(
        "customer_name_not_in_quote",
        `body.customerWins[${i}]`,
        `Customer "${win.customerName}" is named, but its quote does not name it. Leave the name empty and describe the customer instead.`,
      );
    }
  });
}

/** One line per issue, for logs and the review screen. */
export function formatIssues(issues: Issue[]): string {
  return issues.map((issue) => `- [${issue.code}] ${issue.path}: ${issue.message}`).join("\n");
}
