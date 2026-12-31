import { setTimeout as sleep } from "node:timers/promises";
import { termsOf } from "./search.rules.ts";
import type { Database } from "../../database/database.ts";
import type { Wanted } from "../../database/ranking.ts";
import { logFailure } from "../../platform/failure-log.ts";
import type { Runtime } from "../../app/runtime.ts";

/** Turns a text into a vector of length 1. Texts that say the same have similar ones. */
export type Embed = (text: string) => Promise<{ meaning: Array<number>; isReadable: boolean }>;

/** Do it before the transaction that searches, so that none stays open meanwhile. */
export async function wantedBy({ embed }: Pick<Runtime, "embed">, query: string): Promise<Wanted> {
  const { terms, said } = termsOf(query);
  return { terms, said, ...(await embed(said)) };
}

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
      const count = await database.readPassages(meaningOf, AT_ONCE).catch((error: unknown) => {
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
