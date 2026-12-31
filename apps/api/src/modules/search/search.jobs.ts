import { setTimeout as sleep } from "node:timers/promises";
import type { Database } from "../../database/database.ts";
import type { Embed } from "../../platform/embedder.ts";
import { logFailure } from "../../platform/failure-log.ts";

const AT_ONCE = 16;
const IDLE_MS = 1000;
/** It is close to nothing. */
const NO_MEANING = Array.from({ length: 384 }, () => 0);

/**
 * Gives every new passage its meaning. A passage without one is all that says so, so nothing is lost
 * with a worker, and passages from before this existed get theirs too. Returns how to stop.
 */
export function readPassages(database: Database, embed: Embed): () => Promise<void> {
  const stopping = new AbortController();
  const { signal } = stopping;
  const meaningOf = async (text: string) => {
    try {
      return (await embed(text)).meaning;
    } catch (error) {
      logFailure(
        "A passage is found only by its words, because the model could not read it",
        error,
      );
      return NO_MEANING;
    }
  };
  const work = async () => {
    while (!signal.aborted) {
      const count = await database.passages.read(meaningOf, AT_ONCE).catch((error: unknown) => {
        logFailure("Reading passages for the search failed", error);
        return 0;
      });
      if (count < AT_ONCE) {
        await sleep(IDLE_MS, undefined, { signal }).catch(() => undefined);
      }
    }
  };
  const working = work();
  return () => {
    stopping.abort();
    return working;
  };
}
