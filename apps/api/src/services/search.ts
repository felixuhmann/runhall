import { SEARCH_LIMIT } from "@company/shared";
import type { SearchResults } from "@company/shared";
import { snippetOf } from "../domain/search.ts";
import { enter } from "./gate.ts";
import { searchIssues } from "./issues.ts";
import { searchPages } from "./pages.ts";
import { wantedBy } from "./passages.ts";
import type { Actor, Runtime } from "./runtime.ts";

/** The menu shows one line of it. */
const SNIPPET_LENGTH = 240;

/** Row-level security leaves out what this person cannot open. */
export async function search(
  runtime: Runtime,
  actor: Actor,
  workspaceId: string,
  query: string,
): Promise<SearchResults> {
  const userId = actor.id;
  const wanted = await wantedBy(runtime, query);
  const [pages, { issuePrefix, issues }, threads, projects] = await Promise.all([
    searchPages(runtime, { userId }, workspaceId, wanted, SNIPPET_LENGTH),
    enter(runtime.database, { userId, workspaceId }, async (entry) => ({
      ...(await searchIssues(entry, query, wanted, SNIPPET_LENGTH)),
      issuePrefix: entry.workspace.issuePrefix,
    })),
    enter(runtime.database, { userId, workspaceId }, ({ records }) =>
      records.search.threads(wanted, SEARCH_LIMIT),
    ),
    enter(runtime.database, { userId, workspaceId }, ({ records }) =>
      records.projects.search(wanted, SEARCH_LIMIT),
    ),
  ]);
  return {
    pages,
    issuePrefix,
    issues,
    projects,
    threads: threads.map(({ id, title, agent, handedOverBy, hit }) => ({
      id,
      title,
      agent,
      snippet: hit ? snippetOf(hit.text, hit.found, SNIPPET_LENGTH) : [],
      isTask: handedOverBy !== null,
    })),
  };
}
