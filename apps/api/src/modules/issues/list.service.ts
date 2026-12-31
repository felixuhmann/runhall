import { SEARCH_LIMIT, readIssueKey, withNames } from "@company/shared";
import type { IssueList, IssueMatch } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { Wanted } from "../../database/ranking.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { snippetOf } from "../search/snippet.rules.ts";
import type { Among } from "./issues.repository.ts";
import { toSummary } from "./issues.service.ts";

/** All that are not in Trash, the newest first. */
export const allIssues = async ({ issues }: WorkspaceRecords) =>
  (await issues.changed(null)).rows.map(toSummary);

/** FOR-12 puts that issue first. With `among`, only these issues can be found. */
export async function searchIssues(
  { records: { issues }, workspace: { issuePrefix } }: Pick<Entry, "records" | "workspace">,
  query: string,
  wanted: Wanted,
  length: number,
  among: Among | null = null,
): Promise<{ total: number; issues: Array<IssueMatch> }> {
  const number = readIssueKey(query, issuePrefix);
  const named = number === null ? null : await issues.find({ number });
  const isThere = named && !named.trashedAt && (!among || among.ids.includes(named.id));
  const exact = isThere ? named : null;
  const { total, rows, nameOf } = await issues.search(wanted, SEARCH_LIMIT, {
    first: exact?.id ?? null,
    among,
  });
  const found = rows.map((row) => ({
    ...toSummary(row),
    snippet: snippetOf(withNames(row.text, nameOf), row.found, length),
    isExact: row.id === exact?.id,
  }));
  if (!exact || found[0]?.isExact) {
    return { total, issues: found };
  }
  const first = { ...toSummary(exact), snippet: snippetOf(exact.body, [], length), isExact: true };
  return { total: total + 1, issues: [first, ...found].slice(0, SEARCH_LIMIT) };
}

export function listIssues(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  since: string | null,
): Promise<IssueList> {
  return enter(
    database,
    { userId: actor.id, workspaceId, isSnapshot: true },
    async ({ records, workspace: { issuePrefix } }) => {
      const { cursor, rows } = await records.issues.changed(since);
      return {
        cursor,
        all: since === null,
        issuePrefix,
        issues: rows.filter(({ trashedAt }) => !trashedAt).map(toSummary),
        gone: rows.filter(({ trashedAt }) => trashedAt).map(({ id }) => id),
        labels: await records.labels.all(),
        agents: await records.agents.onIssues(),
        projects: await records.projects.choices(),
        deals: await records.deals.ofIssues(),
        companies: await records.companies.ofWork(),
        views: await records.views.all("issue"),
      };
    },
  );
}
