/**
 * The two examples on the Help page. A button opens the start screen with
 * ?example=market or ?example=deep_dive, which fills the form; nothing starts
 * (and nothing is spent) until the user presses Start.
 */
export const EXAMPLES = {
  market: { mode: "market", values: { product: "AI meeting assistant", country: "Germany" } },
  deep_dive: { mode: "deep_dive", values: { company: "Cerence (CRNC)", market: "In-car voice AI" } },
} as const;

export type ExampleName = keyof typeof EXAMPLES;

/** The example named in a query string such as "?example=market"; null for none or an unknown name. */
export function exampleFromQuery(search: string): (typeof EXAMPLES)[ExampleName] | null {
  const name = new URLSearchParams(search).get("example");
  return name && Object.hasOwn(EXAMPLES, name) ? EXAMPLES[name as ExampleName] : null;
}

/** The numbers the Help page shows, read from the app's settings so the text stays true. */
export interface HelpFacts {
  dailyRuns: number;
  dailyCostUsd: number;
  runCostUsd: number;
  runMinutes: number;
  questionsPerReport: number;
}
