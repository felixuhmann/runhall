import { withNames } from "@company/shared";
import { snippetOf } from "../domain/search.ts";
import type { FoundSales } from "../domain/search.ts";
import type { Wanted } from "../repositories/passages.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";

/** Companies, contacts and deals, each kind with its best match first. */
export async function searchSales(
  { salesSearch }: Pick<WorkspaceRecords, "salesSearch">,
  wanted: Wanted,
  { limit, length }: { limit: number; length: number },
): Promise<Array<FoundSales>> {
  const { rows, nameOf } = await salesSearch.find(wanted, limit);
  return rows.map(({ text, found, ...row }) => ({
    ...row,
    snippet: snippetOf(withNames(text, nameOf), found, length),
  }));
}
