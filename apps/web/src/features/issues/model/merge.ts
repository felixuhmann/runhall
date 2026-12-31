import type { IssueList } from "@company/shared";

const DAY = 24 * 60 * 60 * 1000;

/**
 * Where to go on from the list that this window has. After a day it starts anew, long before an issue
 * that went to Trash is deleted and nobody can say any more that it is gone.
 */
export const sinceOf = (known: IssueList | undefined, answeredAt: number, now = Date.now()) =>
  known && now - answeredAt < DAY ? known.cursor : null;

export function mergeIssues(known: IssueList | undefined, answer: IssueList): IssueList {
  if (answer.all || !known) {
    return answer;
  }
  const issues = new Map(known.issues.map((issue) => [issue.id, issue]));
  for (const id of answer.gone) {
    issues.delete(id);
  }
  for (const issue of answer.issues) {
    issues.set(issue.id, issue);
  }
  return {
    cursor: answer.cursor,
    all: true,
    issuePrefix: answer.issuePrefix,
    issues: [...issues.values()].toSorted((one, other) => other.number - one.number),
    gone: [],
    labels: answer.labels,
    agents: answer.agents,
    projects: answer.projects,
    deals: answer.deals,
    companies: answer.companies,
    views: answer.views,
  };
}
