import { SEARCH_LIMIT } from "@company/shared";
import type { SalesKind, SearchResults } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { searchSales } from "../customers/search.service.ts";
import { searchIssues } from "../issues/list.service.ts";
import { wantedBy } from "../models/wanted.service.ts";
import { searchPages } from "../pages/pages.service.ts";
import { searchRoutines } from "../routines/search.service.ts";
import { namedBy, writerOf } from "../runs/history.text.ts";
import { snippetOf } from "./snippet.rules.ts";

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
  const [pages, { issuePrefix, issues }, threads, projects, objectives, sales, routines] =
    await Promise.all([
      searchPages(runtime, { userId }, workspaceId, wanted, SNIPPET_LENGTH),
      enter(runtime.database, { userId, workspaceId }, async (entry) => ({
        ...(await searchIssues(entry, query, wanted, SNIPPET_LENGTH)),
        issuePrefix: entry.workspace.issuePrefix,
      })),
      enter(runtime.database, { userId, workspaceId }, async ({ records }) => {
        const found = await records.search.threads(wanted, SEARCH_LIMIT);
        const names = await records.actors.names(found.flatMap(({ hit }) => namedBy(hit?.copied)));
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
      searchSales(
        (work) => enter(runtime.database, { userId, workspaceId }, ({ records }) => work(records)),
        wanted,
        { limit: SEARCH_LIMIT, length: SNIPPET_LENGTH },
      ),
      enter(runtime.database, { userId, workspaceId }, ({ records }) =>
        searchRoutines(records, wanted, { limit: SEARCH_LIMIT, length: SNIPPET_LENGTH }),
      ),
    ]);
  const ofKind = (wantedKind: SalesKind) => sales.filter(({ kind }) => kind === wantedKind);
  return {
    pages,
    issuePrefix,
    issues,
    projects,
    objectives,
    companies: ofKind("company"),
    contacts: ofKind("contact"),
    deals: ofKind("deal"),
    routines,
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
