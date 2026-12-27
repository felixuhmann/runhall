import { SEARCH_LIMIT } from "@company/shared";
import type { SearchResults } from "@company/shared";
import { snippetSegments } from "../domain/page.ts";
import { enter } from "./gate.ts";
import { searchPages } from "./pages.ts";
import type { Actor, Runtime } from "./runtime.ts";

/** Row-level security leaves out what this person cannot open. */
export async function search(
  runtime: Runtime,
  actor: Actor,
  workspaceId: string,
  query: string,
): Promise<SearchResults> {
  const userId = actor.id;
  const [pages, threads] = await Promise.all([
    searchPages(runtime, { userId }, workspaceId, query),
    enter(runtime.database, { userId, workspaceId }, ({ records }) =>
      records.search.threads(query, SEARCH_LIMIT),
    ),
  ]);
  return {
    pages,
    threads: threads.map(({ id, title, agent, handedOverBy, hit }) => ({
      id,
      title,
      agent,
      snippet: snippetSegments(hit?.snippet ?? ""),
      isTask: handedOverBy !== null,
    })),
  };
}
