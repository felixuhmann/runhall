import {
  issueFilter,
  issueGroup,
  issueLayout,
  issueOrder,
  issueView,
  issueViewSettings,
  noFilter,
} from "@company/shared";
import type { IssueView, SavedIssueView } from "@company/shared";
import { createLoader, createSerializer, parseAsBoolean, parseAsStringLiteral } from "nuqs";
import type { inferParserType } from "nuqs";
import { addressIn } from "@/features/pages/model/address";
import type { Here } from "@/features/pages/model/address";
import { linked, viewAddress, viewsOf } from "@/features/views/model/views";
import { parseAsId, listOf } from "@/lib/address";

/** The list that is open, or the one that an open issue was found in. A default is left out. */
export const address = {
  view: parseAsStringLiteral([...issueView.options, "trash"]).withDefault("active"),
  status: listOf(issueFilter.shape.status.element),
  priority: listOf(issueFilter.shape.priority.element),
  assignee: listOf(issueFilter.shape.assignee.element),
  agent: listOf(issueFilter.shape.agent.element),
  label: listOf(issueFilter.shape.label.element),
  project: listOf(issueFilter.shape.project.element),
  deal: listOf(issueFilter.shape.deal.element),
  customer: listOf(issueFilter.shape.customer.element),
  due: listOf(issueFilter.shape.due.element),
  group: parseAsStringLiteral(issueGroup.options).withDefault("status"),
  order: parseAsStringLiteral(issueOrder.options).withDefault("priority"),
  layout: parseAsStringLiteral(issueLayout.options).withDefault("list"),
  /** The project whose issues are open. It is not a filter, so clearing those keeps it. */
  fromProject: parseAsId,
  /** The company whose issues are open, in the same way. */
  fromCompany: parseAsId,
  /** Whether the follow-ups of Sales are open. Then `view` is `mine` or `all`. */
  fromSales: parseAsBoolean.withDefault(false),
  ...viewAddress,
};
export type IssueAddress = inferParserType<typeof address>;
export const readAddress = createLoader(address);
const withAddress = createSerializer(address);
const usual = readAddress("");

export const issueViews = viewsOf<IssueAddress, SavedIssueView>(usual, (shown) => ({
  kind: "issue",
  settings: issueViewSettings.parse(shown),
}));
export const noViews: Array<SavedIssueView> = [];

export type Whose = Pick<IssueAddress, "fromProject" | "fromCompany" | "fromSales">;
/** Whether these are the issues of a project or a company, or the follow-ups, where there are no views. */
export const isWithinScope = ({ fromProject, fromCompany, fromSales }: Partial<Whose>) =>
  fromSales === true || Boolean(fromProject ?? fromCompany);

function scopePath({ fromProject, fromCompany, fromSales }: Partial<Whose>) {
  if (fromSales) {
    return "sales/follow-ups";
  }
  return fromProject
    ? `projects/${fromProject}/issues`
    : `sales/companies/${fromCompany ?? ""}/issues`;
}

export function issuesPath(workspaceId: string, shown: Partial<IssueAddress> = {}) {
  if (!isWithinScope(shown)) {
    return withAddress(`/w/${workspaceId}/issues`, linked(shown));
  }
  return withAddress(`/w/${workspaceId}/${scopePath(shown)}`, {
    ...shown,
    ...(shown.fromSales ? null : { view: null }),
    fromProject: null,
    fromCompany: null,
    fromSales: null,
  });
}

/** The follow-ups of all deals by the day they are due, late ones first. */
export const followUpsAddress = {
  fromSales: true,
  view: "all",
  group: "due",
  order: "due",
} as const;
export const followUpsPath = (workspaceId: string, view: "all" | "mine") =>
  issuesPath(workspaceId, { ...followUpsAddress, view });

/** Only the number, so that a link outlives a change of the prefix. */
export const issuePath = (workspaceId: string, number: number, shown: Partial<IssueAddress> = {}) =>
  withAddress(`/w/${workspaceId}/issues/${number}`, {
    ...linked(shown),
    ...(isWithinScope(shown) && !shown.fromSales ? { view: null } : null),
  });

const issueLink = /^issue:([1-9]\d{0,8})$/iu;
/** The number of the issue a Markdown address points to, or undefined for any other address. */
export const linkedIssue = (address: string) => {
  const digits = issueLink.exec(address)?.[1];
  return digits === undefined ? undefined : Number(digits);
};

/** The number when the whole text is the address of an issue in the workspace that is open. */
export const pastedIssue = (text: string, here: Here) =>
  linkedIssue(`issue:${addressIn("issues", text, here)}`);

/** An issue that was opened from Trash stands among the active ones. */
export const viewOf = ({ view }: Pick<IssueAddress, "view">): IssueView =>
  view === "trash" ? "active" : view;

export const withoutFilters = ({ saved }: IssueAddress): Partial<IssueAddress> =>
  saved === null ? noFilter : { ...noFilter, view: "all" };
