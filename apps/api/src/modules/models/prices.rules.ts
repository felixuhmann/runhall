import type { TokenCounts, TurnUsage } from "@company/shared";
import { z } from "zod";

/** Repositories know what a turn used under these names. */
export type UsedTokens = TokenCounts;
export type UsedModels = TurnUsage;

/** In US dollars for one token. */
export type Prices = Map<string, TokenCounts>;

/** No token costs a dollar. */
const dollars = z.number().nonnegative().max(1);
/** What this needs of an entry in the list of LiteLLM. */
const listed = z.object({
  litellm_provider: z.enum(["anthropic", "openai"]),
  input_cost_per_token: dollars,
  output_cost_per_token: dollars,
  cache_read_input_token_cost: dollars.nullish(),
  cache_creation_input_token_cost: dollars.nullish(),
  cache_creation_input_token_cost_above_1hr: dollars.nullish(),
});

/**
 * The prices at Anthropic and OpenAI themselves, under the exact name of each model. Where the list has
 * no price for the cache, that of other input counts, as in T3 Code.
 */
export function readPrices(list: unknown): Prices {
  const prices: Prices = new Map();
  for (const [name, entry] of Object.entries(z.record(z.string(), z.unknown()).parse(list))) {
    const { data } = listed.safeParse(entry);
    if (data) {
      const input = data.input_cost_per_token;
      const cacheWrite = data.cache_creation_input_token_cost ?? input;
      prices.set(name, {
        input,
        cacheRead: data.cache_read_input_token_cost ?? input,
        cacheWrite,
        cacheWriteHour: data.cache_creation_input_token_cost_above_1hr ?? cacheWrite,
        output: data.output_cost_per_token,
      });
    }
  }
  return prices;
}

/** What these tokens would cost through the API, and how much more without reading from a cache. */
export function costOf(tokens: TokenCounts, price: TokenCounts | undefined) {
  if (!price) {
    return { cost: null, saved: null };
  }
  const cost =
    tokens.input * price.input +
    tokens.cacheRead * price.cacheRead +
    tokens.cacheWrite * price.cacheWrite +
    tokens.cacheWriteHour * price.cacheWriteHour +
    tokens.output * price.output;
  return { cost, saved: tokens.cacheRead * (price.input - price.cacheRead) };
}
