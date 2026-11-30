import type { MeasuredUsage } from "@/lib/usage/types";

/** Prices per token in USD, as OpenRouter's model list gives them. */
export interface ModelPrice {
  prompt: number;
  completion: number;
}

interface MessageLike {
  usage_metadata?: { input_tokens?: number; output_tokens?: number };
  response_metadata?: Record<string, unknown>;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

/**
 * Reads tokens and cost from a LangChain message. OpenRouter puts the cost
 * it charged in `usage.cost`, which LangChain keeps in
 * `response_metadata.usage`. When the cost is missing but a price is known,
 * the cost is estimated from the tokens and marked as an estimate.
 */
export function usageFromMessage(message: MessageLike, price?: ModelPrice | null): MeasuredUsage {
  const metadata = message.response_metadata ?? {};
  const rawUsage = (metadata.usage ?? {}) as Record<string, unknown>;
  const inputTokens =
    toNumber(message.usage_metadata?.input_tokens) ?? toNumber(rawUsage.prompt_tokens);
  const outputTokens =
    toNumber(message.usage_metadata?.output_tokens) ?? toNumber(rawUsage.completion_tokens);
  const model = typeof metadata.model_name === "string" ? metadata.model_name : null;

  const reported = toNumber(rawUsage.cost);
  if (reported !== null) {
    return { model, inputTokens, outputTokens, costUsd: reported, costSource: "reported" };
  }
  const estimated = estimateCost(inputTokens, outputTokens, price);
  if (estimated !== null) {
    return { model, inputTokens, outputTokens, costUsd: estimated, costSource: "estimated" };
  }
  return { model, inputTokens, outputTokens, costUsd: null, costSource: "unknown" };
}

export function estimateCost(
  inputTokens: number | null,
  outputTokens: number | null,
  price?: ModelPrice | null,
): number | null {
  if (!price || inputTokens === null || outputTokens === null) return null;
  return inputTokens * price.prompt + outputTokens * price.completion;
}

const priceCache = new Map<string, { price: ModelPrice | null; fetchedAt: number }>();
const PRICE_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * A model's price from OpenRouter's public model list, cached for six hours.
 * Returns null when the list cannot be read, so a missing price never stops
 * a run; the cost is then recorded as unknown.
 */
export async function getModelPrice(
  model: string,
  baseUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<ModelPrice | null> {
  const hit = priceCache.get(model);
  if (hit && Date.now() - hit.fetchedAt < PRICE_TTL_MS) return hit.price;
  let price: ModelPrice | null = null;
  try {
    const response = await fetchFn(`${baseUrl}/models`, { signal: AbortSignal.timeout(10_000) });
    if (response.ok) {
      const body = (await response.json()) as {
        data?: { id: string; pricing?: { prompt?: string; completion?: string } }[];
      };
      const entry = body.data?.find((m) => m.id === model);
      const prompt = toNumber(entry?.pricing?.prompt);
      const completion = toNumber(entry?.pricing?.completion);
      if (prompt !== null && completion !== null) price = { prompt, completion };
    }
  } catch {
    price = null;
  }
  priceCache.set(model, { price, fetchedAt: Date.now() });
  return price;
}

export function clearPriceCache(): void {
  priceCache.clear();
}
