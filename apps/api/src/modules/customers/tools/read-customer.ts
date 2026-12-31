import { SEARCH_LIMIT, byId, customerOf, isOpen, issueKey } from "@company/shared";
import type { IssueSummary } from "@company/shared";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { projectForModel } from "../../projects/projects.text.ts";

/** The work for a company: its projects, and the open issues that have it as customer, the newest first. */
export async function workFor(
  { projects, deals, workspaces }: WorkspaceRecords,
  companyId: string,
  all: Array<IssueSummary>,
) {
  const places = { projects: byId(await projects.choices()), deals: byId(await deals.choices()) };
  const open = all.filter(
    (issue) => isOpen(issue.status) && customerOf(issue, places) === companyId,
  );
  const prefix = await workspaces.prefix();
  return {
    projects: (await projects.live())
      .filter(({ company }) => company?.id === companyId)
      .map(projectForModel),
    openIssues: {
      total: open.length,
      issues: open.slice(0, SEARCH_LIMIT).map(({ number, title, status, priority, assignee }) => ({
        key: issueKey(prefix, number),
        number,
        title,
        status,
        priority,
        assignee: assignee?.name ?? null,
      })),
    },
  };
}
