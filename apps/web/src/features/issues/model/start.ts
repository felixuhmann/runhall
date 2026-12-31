import { dayIn, dueGroup, issuePriority, issueStatus } from "@company/shared";
import type { CreateIssueInput, IssueGroup } from "@company/shared";
import type { Shown } from "./arrangement.ts";
import { arrangementOf } from "./arrangement.ts";
import { idOf, assignmentTo } from "./move.ts";

/** What someone already knows about an issue that they add. */
export type IssueStart = Pick<
  CreateIssueInput,
  | "status"
  | "priority"
  | "assigneeId"
  | "dueOn"
  | "labelIds"
  | "assignment"
  | "dealId"
  | "companyId"
  | "parent"
>;

/**
 * What is left when each of these allows only some. An empty one allows everything. A value can
 * come twice, because someone can filter by Me and by their own name.
 */
function allowedBy<Value>(lists: Array<Array<Value>>): Array<Value> {
  const [first = [], ...others] = lists.filter((list) => list.length > 0);
  return [...new Set(first)].filter((value) => others.every((other) => other.includes(value)));
}
const only = <Value>(values: Array<Value>) => (values.length === 1 ? values[0] : undefined);

/** A group as someone saw it. Another person can group the view in another way at any time. */
export interface Within {
  group: IssueGroup;
  key: string;
}

/**
 * An issue that is added in a list, or in one of its groups, belongs there. It starts with what the
 * filters leave no choice about. A follow-up belongs to whoever adds it.
 */
export function startIn(
  shown: Shown,
  { me: userId, today }: { me: string; today: string },
  within?: Within,
): IssueStart {
  const { filters } = arrangementOf(shown);
  const assignees = filters.map(({ assignee }) =>
    assignee.map((value) => (value === "me" ? userId : value)),
  );
  const label = only(allowedBy(filters.map((filter) => filter.label))) ?? "none";
  const project = only(allowedBy(filters.map((filter) => filter.project))) ?? "none";
  const deal =
    only(allowedBy(filters.map((filter) => (filter.deal.includes("any") ? [] : filter.deal)))) ??
    "none";
  const customer = only(allowedBy(filters.map((filter) => filter.customer))) ?? "none";
  const labelIds = label === "none" ? [] : [label];
  const start: IssueStart = {
    status: only(allowedBy(filters.map(({ status }) => status))) ?? "todo",
    priority: only(allowedBy(filters.map(({ priority }) => priority))) ?? "none",
    assigneeId: idOf(only(allowedBy(assignees)) ?? (shown.fromSales ? userId : "none")),
    dueOn: null,
    labelIds,
    assignment: assignmentTo(idOf(project)),
    dealId: idOf(deal),
    companyId: idOf(customer),
    parent: null,
  };
  if (!within) {
    return start;
  }
  const { group, key } = within;
  switch (group) {
    case "status":
      return { ...start, status: issueStatus.parse(key) };
    case "priority":
      return { ...start, priority: issuePriority.parse(key) };
    case "assignee":
      return { ...start, assigneeId: idOf(key) };
    case "label":
      return { ...start, labelIds: key === "none" ? [] : [...new Set([key, ...labelIds])] };
    case "project":
      return { ...start, assignment: assignmentTo(idOf(key)) };
    case "customer":
      return { ...start, companyId: idOf(key) };
    case "due":
      return { ...start, dueOn: dayIn(dueGroup.parse(key), today) ?? null };
    // An agent starts to work as soon as it gets an issue, so nobody adds one there in passing.
    case "agent":
      return start;
  }
}
