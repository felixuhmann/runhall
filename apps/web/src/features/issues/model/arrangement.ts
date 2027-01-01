import {
  VIEW_FILTER,
  byId,
  isOpen,
  issueFilter,
  issueKey,
  issueStatus,
  noFilter,
} from "@company/shared";
import type {
  Issue,
  IssueArrangement,
  IssueFilter,
  IssueSummary,
  Places,
  SavedIssueView,
} from "@company/shared";
import type { IssueAddress, Whose } from "./address.ts";
import { isWithinScope, viewOf } from "./address.ts";
import { followUpsName, viewName } from "./wording.ts";

/** Someone who changes a view that is gone keeps their list, but not its name. */
export function titleOf(
  { view, saved, fromSales }: IssueAddress,
  savedView: SavedIssueView | undefined,
) {
  if (fromSales) {
    return followUpsName[view === "mine" ? "mine" : "all"];
  }
  return saved === null ? viewName[view] : (savedView?.name ?? "Saved view");
}

/** An address, or what a saved view keeps of one. */
export type Shown = Omit<IssueAddress, keyof Whose | "saved" | "edit"> & Partial<Whose>;

export const openStatuses = issueStatus.options.filter(isOpen);

/** What stands before the filters someone chose: the project, company or follow-ups, or the view. */
function scopeOf(shown: Shown): IssueFilter {
  if (shown.fromSales) {
    return {
      ...noFilter,
      status: openStatuses,
      deal: ["any"],
      assignee: shown.view === "mine" ? ["me"] : [],
    };
  }
  return isWithinScope(shown)
    ? {
        ...noFilter,
        project: shown.fromProject ? [shown.fromProject] : [],
        customer: shown.fromCompany ? [shown.fromCompany] : [],
      }
    : VIEW_FILTER[viewOf(shown)];
}

export function arrangementOf(shown: Shown): IssueArrangement {
  const { status, priority, assignee, agent, label, project, deal, customer, due } = shown;
  const { group, order, layout } = shown;
  return {
    filters: [
      scopeOf(shown),
      { status, priority, assignee, agent, label, project, deal, customer, due },
    ],
    group,
    order,
    layout,
  };
}

/** What a saved view began from narrows it like a filter, and goes like one. */
export const hasScope = ({ saved, view }: IssueAddress) => saved !== null && view !== "all";
export const hasFilter = (shown: IssueAddress) =>
  hasScope(shown) || issueFilter.keyof().options.some((field) => shown[field].length > 0);

/** The issues with this in their key or title. One that it names exactly comes first. */
export function matchingIssues(issues: Array<IssueSummary>, prefix: string, text: string) {
  const wanted = text.trim().toLowerCase();
  const keyOf = ({ number }: IssueSummary) => issueKey(prefix, number).toLowerCase();
  const isNamed = (issue: IssueSummary) =>
    keyOf(issue) === wanted || String(issue.number) === wanted;
  const found = issues.filter((issue) =>
    `${keyOf(issue)} ${issue.title.toLowerCase()}`.includes(wanted),
  );
  return [...found.filter(isNamed), ...found.filter((issue) => !isNamed(issue))];
}

/** What an issue that is open says about its own project and deal. */
export const placesOf = ({ projects, deal }: Pick<Issue, "projects" | "deal">): Places => ({
  projects: byId(projects),
  deals: byId(deal ? [deal] : []),
});
