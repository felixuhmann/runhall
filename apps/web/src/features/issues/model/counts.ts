import { VIEW_FILTER, byId, issueView, matchesAll } from "@company/shared";
import type { IssueFilter, IssueList, Looker } from "@company/shared";
import { arrangementOf } from "./arrangement.ts";

/** How many issues each view has, by its name or the ID of a saved one. None until the list is there. */
export function countsIn(
  list: Pick<IssueList, "issues" | "projects" | "deals" | "views"> | undefined,
  who: Pick<Looker, "me" | "today">,
): ReadonlyMap<string, number> {
  if (!list) {
    return new Map();
  }
  const looker = { ...who, projects: byId(list.projects), deals: byId(list.deals) };
  const countIn = (filters: Array<IssueFilter>) =>
    list.issues.filter((issue) => matchesAll(issue, filters, looker)).length;
  return new Map<string, number>([
    ...issueView.options.map((view) => [view, countIn([VIEW_FILTER[view]])] as const),
    ...list.views.map(
      ({ id, settings }) => [id, countIn(arrangementOf(settings).filters)] as const,
    ),
  ]);
}
