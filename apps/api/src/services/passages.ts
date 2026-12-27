import { setTimeout as sleep } from "node:timers/promises";
import { termsOf } from "../domain/search.ts";
import type { Database } from "../repositories/database.ts";
import type { Wanted } from "../repositories/passages.ts";
import { logFailure } from "./failure-log.ts";
import type { Runtime } from "./runtime.ts";

/** Turns a text into a vector of length 1. Texts that say the same have similar ones. */
export type Embed = (text: string) => Promise<{ meaning: Array<number>; isReadable: boolean }>;

/** Do it before the transaction that searches, so that none stays open meanwhile. */
export async function wantedBy({ embed }: Pick<Runtime, "embed">, query: string): Promise<Wanted> {
  const { terms, said } = termsOf(query);
  return { terms, ...(await embed(said)) };
}

const AT_ONCE = 16;
const IDLE_MS = 1000;

/**
 * Gives every new passage its meaning. A passage without one is all that says so, so nothing is lost
 * with a worker, and passages from before this existed get theirs too. Returns how to stop.
 */
export function readPassages(database: Database, embed: Embed): () => Promise<void> {
  const stopping = new AbortController();
  const { signal } = stopping;
  const work = async () => {
    while (!signal.aborted) {
      const count = await database.readPassages(embed, AT_ONCE).catch((error: unknown) => {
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
