import type { SearchResults } from "@company/shared";
import type { Wanted } from "../../database/ranking.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { snippetOf } from "../search/snippet.rules.ts";

/** Those that whoever acts sees, by name and by what they are told to do. None in Trash. */
export async function searchRoutines(
  { routines }: WorkspaceRecords,
  wanted: Wanted,
  { limit, length }: { limit: number; length: number },
): Promise<SearchResults["routines"]> {
  return (await routines.search(wanted, limit)).map(({ text, found, ...routine }) => ({
    ...routine,
    snippet: snippetOf(text, found, length),
  }));
}
