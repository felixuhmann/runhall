import { SEARCH_LIMIT } from "@company/shared";
import type { SearchResults } from "@company/shared";
import { namedBy, writerOf } from "../domain/run.ts";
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
  const [pages, { issuePrefix, issues }, threads, projects, objectives] = await Promise.all([
    searchPages(runtime, { userId }, workspaceId, wanted, SNIPPET_LENGTH),
    enter(runtime.database, { userId, workspaceId }, async (entry) => ({
      ...(await searchIssues(entry, query, wanted, SNIPPET_LENGTH)),
      issuePrefix: entry.workspace.issuePrefix,
    })),
    enter(runtime.database, { userId, workspaceId }, async ({ records }) => {
      const found = await records.search.threads(wanted, SEARCH_LIMIT);
      const names = await records.runs.names(found.flatMap(({ hit }) => namedBy(hit?.copied)));
      return found.map((thread) => ({
        ...thread,
        copiedFrom: thread.hit?.copied ? writerOf(thread.hit.copied, names) : null,
      }));
    }),
    enter(
      runtime.database,
      { userId, workspaceId },
      async ({ records }) => (await records.projects.search(wanted, SEARCH_LIMIT, null)).found,
    ),
    enter(
      runtime.database,
      { userId, workspaceId },
      async ({ records }) => (await records.objectives.search(wanted, SEARCH_LIMIT, null)).found,
    ),
  ]);
  return {
    pages,
    issuePrefix,
    issues,
    projects,
    objectives,
    threads: threads.map(({ id, title, agent, handedOverBy, hit, copiedFrom }) => ({
      id,
      title,
      agent,
      snippet: hit ? snippetOf(hit.text, hit.found, SNIPPET_LENGTH) : [],
      copiedFrom,
      isTask: handedOverBy !== null,
    })),
  };
}
