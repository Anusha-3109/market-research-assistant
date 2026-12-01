import { z } from "zod";

/**
 * Does a market figure fit the product and country asked about? The model
 * answers two narrow questions (which product, which place); this rule in
 * code decides. Used by the market workflow (to leave out or label figures)
 * and by the evaluation's judge panel, so both apply the same rule.
 */

export const figureProductSchema = z.enum(["same", "broader", "much_broader", "different"]);
export const figurePlaceSchema = z.enum(["the_country", "region_with_country", "global", "other_place", "unclear"]);

export type FigureProduct = z.infer<typeof figureProductSchema>;
export type FigurePlace = z.infer<typeof figurePlaceSchema>;
export type FigureRelevance = "relevant" | "partly" | "not_relevant";

/** What the two answers mean, for the model's instructions. */
export const FIGURE_QUESTIONS =
  'product: "same" if the figure is about the product asked for; "broader" for a close category that contains it (e.g. "medical transcription software" for "AI transcription for doctors"); ' +
  '"much_broader" for a wide field where the product is a small part (e.g. "enterprise agentic AI" or "artificial intelligence" for "AI meeting assistant"); "different" for another product. ' +
  'place: "the_country" asked for, "region_with_country" (e.g. Europe for Germany), "global", "other_place", or "unclear".';

/** Right product and place, and not older than three years. */
export function relevanceOf(v: { product: FigureProduct; place: FigurePlace; year: number | null }, currentYear: number): FigureRelevance {
  const old = v.year !== null && v.year < currentYear - 3;
  // A figure for a wide field ("enterprise agentic AI" for a meeting assistant) tells a founder nothing about their market.
  if (v.product === "different" || v.product === "much_broader" || v.place === "other_place" || old) return "not_relevant";
  if (v.product === "same" && (v.place === "the_country" || v.place === "region_with_country")) return "relevant";
  return "partly";
}

/** The label shown for a figure that fits only partly, so the reader sees what it covers: "… (broader market, global)". */
export function scopeNote(v: { product: FigureProduct; place: FigurePlace }): string {
  const parts = [v.product === "broader" ? "broader market" : null, v.place === "global" ? "global" : v.place === "unclear" ? "place not stated" : null].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : "";
}
