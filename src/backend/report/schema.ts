import { z } from "zod";

/**
 * The shape of every report. A report holds three kinds of content:
 *
 * - Fact: something a source states. Carries source IDs and a short quote.
 * - Derived: a calculation from facts, with its formula and input fact IDs.
 * - Analysis: the agent's own judgement, always labelled, resting on facts.
 *
 * The schema checks structure only (types, enums, IDs). The rules that need
 * the whole report, such as "every source ID exists", are in check.ts, so a
 * broken report gets one clear message per problem.
 */

export const SCHEMA_VERSION = 1 as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected a date as YYYY-MM-DD");
const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/, "expected an ISO date-time in UTC");

export const sourceIdSchema = z.string().regex(/^S\d+$/, "a source ID looks like S1");
const factIdSchema = z.string().regex(/^F\d+$/, "a fact ID looks like F1");
const derivedIdSchema = z.string().regex(/^D\d+$/, "a derived value ID looks like D1");
const analysisIdSchema = z.string().regex(/^A\d+$/, "an analysis ID looks like A1");

// ---------------------------------------------------------------- sources

export const sourceTypeSchema = z.enum([
  "web_page",
  "news",
  "company_site",
  "sec_filing",
  "earnings_release",
  /** A project in CORDIS, the EU's database of funded research. */
  "eu_project",
]);

export const sourceSchema = z.object({
  id: sourceIdSchema,
  url: z.url(),
  title: z.string().min(1),
  site: z.string().min(1),
  type: sourceTypeSchema,
  publishedAt: isoDate.nullable(),
  retrievedAt: isoDateTime,
  /** The company's own website or its own filing. */
  official: z.boolean(),
  /** Fingerprint of the text that was read, so a quote can be checked later. */
  contentHash: z.string().nullable(),
  sec: z
    .object({
      form: z.enum(["10-K", "10-Q", "8-K", "20-F", "other"]),
      accessionNumber: z.string().min(1),
      fiscalPeriod: z.string().nullable(),
    })
    .nullable(),
});

// ------------------------------------------------- the three content kinds

export const factSchema = z.object({
  kind: z.literal("fact"),
  id: factIdSchema,
  claim: z.string().min(1),
  sourceIds: z.array(z.string()),
  /** A short passage from the source that supports the claim. */
  quote: z.string(),
  /** The date the fact describes, when it has one (e.g. a quarter's end). */
  asOf: isoDate.nullable(),
});

/**
 * A share or growth rate a market trend states, as a number for the trends chart:
 * what it is about in a few words ("North America share"), the percentage and the
 * year when the quote states one. Code keeps it only when its number is in the trend's quote.
 */
export const trendFigureSchema = z.object({
  label: z.string().min(1).max(80),
  value: z.number().min(0).max(100),
  unit: z.literal("%"),
  year: z.number().int().nullable(),
  /** The same percentage for other years, when the quote states them ("from 31% in 2023 to 42.3% in 2025"): drawn as a line. */
  otherYears: z
    .array(z.object({ year: z.number().int(), value: z.number().min(0).max(100) }))
    .max(6)
    .optional(),
});

/** A market trend:a fact, with its share or growth rate as a number when it states one (missing in older reports). */
export const trendSchema = factSchema.extend({ figure: trendFigureSchema.optional() });

export const derivedSchema = z.object({
  kind: z.literal("derived"),
  id: derivedIdSchema,
  claim: z.string().min(1),
  amount: z.number(),
  unit: z.string().min(1),
  /** How it was calculated, in words a reader can repeat, e.g. "F3 − F4". */
  formula: z.string().min(1),
  inputs: z.array(z.string()),
});

export const analysisSchema = z.object({
  kind: z.literal("analysis"),
  id: analysisIdSchema,
  text: z.string().min(1),
  /** IDs of the facts or derived values this judgement rests on. */
  basedOn: z.array(z.string()),
});

export type Source = z.infer<typeof sourceSchema>;
export type Fact = z.infer<typeof factSchema>;
export type Trend = z.infer<typeof trendSchema>;
export type TrendFigure = z.infer<typeof trendFigureSchema>;
export type Derived = z.infer<typeof derivedSchema>;
export type Analysis = z.infer<typeof analysisSchema>;

// ------------------------------------------------- mode 1: market report

export const competitorSchema = z.object({
  id: z.string().regex(/^C\d+$/, "a competitor ID looks like C1"),
  name: z.string().min(1),
  website: z.url().nullable(),
  included: z.boolean(),
  /** Why a candidate was dropped; required when `included` is false. */
  droppedReason: z.string().nullable(),
  sellsProduct: factSchema.nullable(),
  sellsInCountry: factSchema.nullable(),
});

export const priceSchema = z.object({
  competitorId: z.string(),
  plan: z.string().min(1),
  /** on_request: the company's own pricing page gives no amount but says to ask (contact sales); its fact quotes that. */
  status: z.enum(["found", "not_found", "on_request"]),
  amount: z.number().nonnegative().nullable(),
  /** ISO 4217 code, e.g. EUR. */
  currency: z.string().regex(/^[A-Z]{3}$/, "expected a currency code such as EUR").nullable(),
  period: z.enum(["one_time", "per_week", "per_month", "per_year", "per_unit", "other"]).nullable(),
  fact: factSchema.nullable(),
});

export const marketFigureSchema = z.object({
  label: z.string().min(1),
  amount: z.number().nullable(),
  unit: z.string().min(1),
  year: z.number().int().nullable(),
  /** Market sizes come from others' published estimates, never verified statistics. */
  estimate: z.literal(true),
  fact: factSchema,
});

// ------------------------------------------- EU funding (both modes)

/** One company's part in one EU-funded project, from CORDIS. Every number is in its fact's quote. */
export const euProjectEntrySchema = z.object({
  /** The company as the report names it. */
  company: z.string().min(1),
  /** The organisation as CORDIS lists it (it may be a subsidiary, e.g. CERENCE GMBH for Cerence Inc.). */
  organisation: z.string().min(1),
  country: z.string().nullable(),
  role: z.enum(["coordinator", "participant", "other"]),
  project: z.object({
    acronym: z.string().min(1),
    title: z.string(),
    startDate: isoDate.nullable(),
    endDate: isoDate.nullable(),
    status: z.string().nullable(),
    /** The EU's contribution to the whole project, in euros. */
    euContribution: z.number().nullable(),
  }),
  /** What this organisation received, in euros. */
  euContribution: z.number().nullable(),
  /** The other organisations in the project, as CORDIS lists them (at most 8). */
  partners: z.array(z.string()),
  fact: factSchema,
});

export const euFundingSchema = z.object({
  entries: z.array(euProjectEntrySchema),
  /** The companies looked up, so "none found" can say for whom. */
  searched: z.array(z.string()),
});

export const marketBodySchema = z.object({
  overview: z.array(z.union([factSchema, analysisSchema])),
  competitors: z.array(competitorSchema),
  prices: z.array(priceSchema),
  marketFigures: z.array(marketFigureSchema),
  trends: z.array(trendSchema),
  swot: z.object({
    strengths: z.array(analysisSchema),
    weaknesses: z.array(analysisSchema),
    opportunities: z.array(analysisSchema),
    threats: z.array(analysisSchema),
  }),
  /** Missing in reports made before EU funding was added. */
  euFunding: euFundingSchema.optional(),
});

// --------------------------------------------- mode 2: incumbent deep-dive

export const relationshipTypeSchema = z.enum(["competitor", "partner", "supplier", "customer"]);

export const deepDiveBodySchema = z.object({
  company: z.object({
    name: z.string().min(1),
    ticker: z.string().min(1),
    cik: z.string().nullable(),
    market: z.string().min(1),
  }),
  revenue: z.array(
    z.object({
      period: z.string().min(1),
      label: z.string().min(1),
      /** One-off items (e.g. a license payment) are kept apart from recurring revenue. */
      type: z.enum(["recurring", "one_off", "unknown"]),
      amount: z.number(),
      unit: z.string().min(1),
      fact: factSchema,
    }),
  ),
  derived: z.array(derivedSchema),
  relationships: z.array(
    z.object({
      company: z.string().min(1),
      type: relationshipTypeSchema,
      note: z.string().nullable(),
      fact: factSchema,
    }),
  ),
  customerWins: z.array(
    z.object({
      /** Only when a source names the customer; otherwise null. */
      customerName: z.string().nullable(),
      /** Always set, e.g. "a major Japanese automaker" or "BYD". */
      customerDescription: z.string().min(1),
      product: z.string().min(1),
      date: isoDate.nullable(),
      fact: factSchema,
    }),
  ),
  events: z.array(
    z.object({
      date: isoDate,
      type: z.enum(["customer_win", "partnership", "launch", "financial", "legal", "leadership", "other"]),
      fact: factSchema,
    }),
  ),
  openings: z.object({
    smallCompany: z.array(analysisSchema),
    largeCompanyOnly: z.array(analysisSchema),
  }),
  risks: z.array(analysisSchema),
  /** Missing in reports made before EU funding was added. */
  euFunding: euFundingSchema.optional(),
});

// ------------------------------------------------------------ the report

const reportBase = {
  schemaVersion: z.literal(SCHEMA_VERSION),
  runId: z.string().min(1),
  title: z.string().min(1),
  createdAt: isoDateTime,
  sources: z.array(sourceSchema),
};

export const marketReportSchema = z.object({
  ...reportBase,
  mode: z.literal("market"),
  input: z.object({ product: z.string().min(1), country: z.string().min(1) }),
  body: marketBodySchema,
});

export const deepDiveReportSchema = z.object({
  ...reportBase,
  mode: z.literal("deep_dive"),
  input: z.object({ company: z.string().min(1), market: z.string().min(1) }),
  body: deepDiveBodySchema,
});

export const reportSchema = z.discriminatedUnion("mode", [marketReportSchema, deepDiveReportSchema]);

export type MarketReport = z.infer<typeof marketReportSchema>;
export type DeepDiveReport = z.infer<typeof deepDiveReportSchema>;
export type Report = z.infer<typeof reportSchema>;
export type ReportMode = Report["mode"];
export type EuFunding = z.infer<typeof euFundingSchema>;
export type EuProjectEntry = z.infer<typeof euProjectEntrySchema>;
