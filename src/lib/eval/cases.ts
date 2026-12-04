import { z } from "zod";

/**
 * Evaluation cases and their answer keys (eval/cases/*.json).
 *
 * An answer key lists what a correct report must contain, each item with the
 * page or filing that shows it. A key is "draft" until a person has checked
 * it against those sources; only "checked" keys count in the results.
 */

const url = z.url();

const keyCompany = z.object({
  name: z.string().min(1),
  /** Other names the company goes by, e.g. "tldv" for "tl;dv". */
  aliases: z.array(z.string()).default([]),
  /** Its website's domain, e.g. "tldv.io"; a report company on this site counts as a match. */
  site: z.string().nullable().default(null),
  /** Where this was checked. */
  source: url,
  note: z.string().optional(),
});

export const marketKeySchema = z.object({
  mustFind: z.array(keyCompany),
  mustNotInclude: z.array(keyCompany.extend({ reason: z.string().min(1) })),
  prices: z.array(
    z.object({
      company: z.string().min(1),
      plan: z.string().min(1),
      amount: z.number().nonnegative(),
      /** Other amounts that are also right, e.g. the price when billed monthly instead of yearly. */
      alsoAccept: z.array(z.number().nonnegative()).default([]),
      currency: z.string().regex(/^[A-Z]{3}$/),
      period: z.enum(["one_time", "per_week", "per_month", "per_year", "per_unit", "other"]),
      source: url,
      note: z.string().optional(),
    }),
  ),
});

export const deepDiveKeySchema = z.object({
  revenue: z.array(
    z.object({
      period: z.string().min(1),
      /** The period's last day (YYYY-MM-DD), so "quarter ending 2026-06-30" matches "Q3 FY2026". */
      endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      label: z.string().min(1),
      type: z.enum(["recurring", "one_off", "unknown"]),
      /** In millions of US dollars, as the report gives them. */
      amount: z.number(),
      /** Allowed difference, in millions (rounding). */
      tolerance: z.number().nonnegative().default(0.15),
      source: url,
      note: z.string().optional(),
    }),
  ),
  relationships: z.array(
    z.object({
      company: z.string().min(1),
      aliases: z.array(z.string()).default([]),
      type: z.enum(["competitor", "partner", "supplier", "customer"]),
      source: url,
      note: z.string().optional(),
    }),
  ),
  /** Customers a report may name, because a source names them. */
  mayName: z.array(z.string()).default([]),
  /** Names a report must never give as a customer (the sources do not name them). */
  mustNotName: z.array(z.string()).default([]),
});

export const questionSchema = z.object({
  question: z.string().min(1),
  /** "answered": the report covers it; "not_covered": the answer must say so. */
  expect: z.enum(["answered", "not_covered"]),
  /** Words a good answer contains (any letters case), e.g. a price. */
  mustMention: z.array(z.string()).default([]),
  /**
   * Words the report's facts must contain for the question to be answerable
   * (e.g. ["tl;dv", "costs"]). When the report lacks them, "not covered" is the
   * right answer and the question counts as a gap in the report, not an Ask error.
   */
  needs: z.array(z.string()).default([]),
});

/**
 * EU funding found in CORDIS for companies a report may list. Scored only for
 * companies the run looked up, since which companies a market run finds varies.
 */
export const euFundingKeySchema = z.object({
  /** Projects that must be shown for the company (when the run looked the company up). */
  mustFind: z.array(
    z.object({
      company: z.string().min(1),
      /** The organisation's legal name in CORDIS. */
      organisation: z.string().min(1),
      project: z.string().min(1),
      /** What the organisation received, in euros (whole euros are enough). */
      euContribution: z.number().nullable(),
      source: url,
      note: z.string().optional(),
    }),
  ),
  /** Organisations that must never be shown for the company (another company with a similar name). */
  mustNotMatch: z
    .array(z.object({ company: z.string().min(1), organisation: z.string().min(1), reason: z.string().min(1), source: url }))
    .default([]),
});
export type EuFundingKey = z.infer<typeof euFundingKeySchema>;

const caseBase = {
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  /** What the case tests, in a sentence. */
  tests: z.string().min(1),
  keyStatus: z.enum(["draft", "checked"]),
  /** Who checked the key and when (YYYY-MM-DD), once checked. */
  checked: z.object({ by: z.string().min(1), on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).nullable().default(null),
  questions: z.array(questionSchema).default([]),
  euFunding: euFundingKeySchema.optional(),
};

export const evalCaseSchema = z.discriminatedUnion("mode", [
  z.object({ ...caseBase, mode: z.literal("market"), input: z.object({ product: z.string(), country: z.string() }), key: marketKeySchema }),
  z.object({ ...caseBase, mode: z.literal("deep_dive"), input: z.object({ company: z.string(), market: z.string() }), key: deepDiveKeySchema }),
]);

export type EvalCase = z.infer<typeof evalCaseSchema>;
export type MarketCase = Extract<EvalCase, { mode: "market" }>;
export type DeepDiveCase = Extract<EvalCase, { mode: "deep_dive" }>;
export type MarketKey = z.infer<typeof marketKeySchema>;
export type DeepDiveKey = z.infer<typeof deepDiveKeySchema>;
export type Question = z.infer<typeof questionSchema>;
