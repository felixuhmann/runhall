import { setTimeout as sleep } from "node:timers/promises";
import type { guardedFetch } from "guarded-fetch";
import { readPrices } from "./prices.rules.ts";
import type { Prices } from "./prices.rules.ts";
import { logFailure } from "../../platform/failure-log.ts";

/** What models cost at each provider, as people keep it for LiteLLM. T3 Code reads the same list. */
const LIST =
  "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
const FRESH_MS = 24 * 60 * 60_000;
/** After a try that failed. */
const AGAIN_MS = 5 * 60_000;
const PATIENCE_MS = 10_000;
/** How long someone waits for the list. It goes on arriving after that. */
const WAIT_MS = 3000;

/**
 * Gives the public prices of models, and asks for them at most once a day. The request says nothing
 * about anyone here. The last list stays when a newer one cannot be had. Null without any.
 */
export function openPrices(send: typeof guardedFetch): () => Promise<Prices | null> {
  let prices: Prices | null = null;
  let asksAgainAt = 0;
  let asking: Promise<void> | undefined;
  async function ask() {
    try {
      const response = await send(LIST, {
        allowedHosts: ["raw.githubusercontent.com"],
        httpsOnly: true,
        redirect: "error",
        signal: AbortSignal.timeout(PATIENCE_MS),
      });
      if (!response.ok) {
        throw new Error("The list of prices is not there");
      }
      const read = readPrices(await response.json());
      if (read.size === 0) {
        throw new Error("The list has no prices");
      }
      prices = read;
      asksAgainAt = Date.now() + FRESH_MS;
    } catch (error) {
      logFailure("Getting the prices of models failed", error);
      asksAgainAt = Date.now() + AGAIN_MS;
    }
  }
  return async () => {
    if (Date.now() >= asksAgainAt) {
      asking ??= ask().finally(() => {
        asking = undefined;
      });
      await Promise.race([asking, sleep(WAIT_MS, undefined, { ref: false })]);
    }
    return prices;
  };
}
