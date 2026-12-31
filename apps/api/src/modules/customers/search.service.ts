import { withNames } from "@company/shared";
import type { SalesKind } from "@company/shared";
import type { Wanted } from "../../database/ranking.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { LEAST_OF_BEST } from "../search/search.rules.ts";
import type { FoundSales } from "../search/search.rules.ts";
import { snippetOf } from "../search/snippet.rules.ts";

const KINDS: Array<SalesKind> = ["company", "contact", "deal"];

/**
 * Companies, contacts and deals, each kind with its best match first. `within` opens a transaction for
 * each kind, so that nobody waits for one after another. What fits far worse than the best of any kind
 * is left out, because short texts mean a little of everything.
 */
export async function searchSales(
  within: <T>(work: (records: WorkspaceRecords) => Promise<T>) => Promise<T>,
  wanted: Wanted,
  { limit, length }: { limit: number; length: number },
): Promise<Array<FoundSales>> {
  const found = await Promise.all(
    KINDS.map((kind) =>
      within(async ({ salesSearch }) => {
        const { rows, nameOf } = await salesSearch.find(kind, wanted, limit);
        return rows.map(({ text, found: words, ...row }) => ({
          ...row,
          snippet: snippetOf(withNames(text, nameOf), words, length),
        }));
      }),
    ),
  );
  const all = found.flat();
  const least = Math.min(1, Math.max(0, ...all.map(({ fit }) => fit))) * LEAST_OF_BEST;
  return all.filter(({ fit }) => fit >= least);
}
