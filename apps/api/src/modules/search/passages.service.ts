import type { Runtime } from "../../app/runtime.ts";
import type { Wanted } from "../../database/ranking.ts";
import { termsOf } from "./search.rules.ts";

/** Do it before the transaction that searches, so that none stays open meanwhile. */
export async function wantedBy({ embed }: Pick<Runtime, "embed">, query: string): Promise<Wanted> {
  const { terms, said } = termsOf(query);
  return { terms, said, ...(await embed(said)) };
}
