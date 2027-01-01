import {
  givenCustomerOf,
  isOpen,
  isOpenProject,
  issueKey,
  partOf,
  priorityName,
  statusName,
} from "@company/shared";
import type {
  ChangeIssueInput,
  CustomerName,
  IssueActivity,
  IssueGroup,
  IssueLayout,
  IssueList,
  ObjectiveSummary,
  IssueOrder,
  IssuePriority,
  IssueSide,
  IssueSummary,
  IssueView,
  Placement,
  Places,
} from "@company/shared";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatDay } from "@/lib/format/time";

export const viewName: Record<IssueView | "trash", string> = {
  mine: "My issues",
  active: "Active",
  backlog: "Backlog",
  all: "All",
  trash: "Trash",
};
export const followUpsName = { all: "Follow-ups", mine: "My follow-ups" };

export const groupByName: Record<IssueGroup, string> = {
  status: "Status",
  priority: "Priority",
  assignee: "Assignee",
  agent: "Agent",
  label: "Label",
  project: "Project",
  customer: "Customer",
  due: "Due day",
};

export const orderName: Record<IssueOrder, string> = {
  priority: "Priority",
  manual: "By hand",
  newest: "Newest",
  due: "Due date",
};

export const layoutName: Record<IssueLayout, string> = { list: "List", board: "Board" };

/** What someone who leaves should know, or nothing when it does not concern them. */
export function describeLeaving(
  who: string,
  { issues, projects }: Pick<IssueList, "issues" | "projects">,
  objectives: Array<ObjectiveSummary>,
  userId: string,
) {
  const count = issues.filter(
    ({ status, assignee }) => isOpen(status) && assignee?.userId === userId,
  ).length;
  const led = projects.filter(
    ({ status, leadId }) => isOpenProject(status) && leadId === userId,
  ).length;
  const owned = objectives.filter(
    ({ status, lead }) => isOpenProject(status) && lead?.userId === userId,
  ).length;
  return [
    count === 0
      ? ""
      : ` ${who} assigned ${count === 1 ? "1 open issue. It" : `${count} open issues. They`} will have no assignee.`,
    led === 0
      ? ""
      : ` ${who} the lead of ${led === 1 ? "1 open project. It" : `${led} open projects. They`} will have no lead.`,
    owned === 0
      ? ""
      : ` ${who} the owner of ${owned === 1 ? "1 open objective. It" : `${owned} open objectives. They`} will have no owner.`,
  ].join("");
}

/** The day a follow-up is due, beside a deal. */
export const formatDue = (day: string, today: string) => (day === today ? "Today" : formatDay(day));

/** Why nobody can set a customer on this issue, or null when somebody can. */
export function whyGiven(
  issue: Pick<IssueSummary, "assignment" | "dealId">,
  places: Places,
  names: ReadonlyMap<string, string>,
): string | null {
  const given = givenCustomerOf(issue, places);
  return (
    given &&
    `The ${given.by} ${given.name} belongs to ${names.get(given.companyId) ?? "a customer"}, and so do all its issues. You can change its customer there.`
  );
}

/** The same for several issues, or null when somebody can set the customer of all of them. */
export function describeGiven(
  issues: Array<Pick<IssueSummary, "assignment" | "dealId">>,
  places: Places,
  names: ReadonlyMap<string, string>,
): string | null {
  const [first] = issues;
  if (first && issues.length === 1) {
    return whyGiven(first, places, names);
  }
  const given = issues.filter((issue) => givenCustomerOf(issue, places) !== null).length;
  if (given === 0) {
    return null;
  }
  if (given === issues.length) {
    return "These issues have the customer of their project or deal. You can change it there.";
  }
  return given === 1
    ? "1 of these issues keeps the customer of its project or deal. You can change it there."
    : `${given} of these issues keep the customer of their project or deal. You can change it there.`;
}

/** Everything in the activity except comments, which stand there with their own words. */
export type IssueEvent = Exclude<IssueActivity, { kind: "comment" }>;

const relationText: Record<IssueSide, (key: string, added: boolean) => string> = {
  parent: (key, added) => (added ? `made this a sub-issue of ${key}` : `took this out of ${key}`),
  child: (key, added) => `${added ? "added" : "removed"} the sub-issue ${key}`,
  blocks: (key, added) => `marked this as ${added ? "" : "no longer "}blocking ${key}`,
  blocked_by: (key, added) => `marked this as ${added ? "" : "no longer "}blocked by ${key}`,
  related: (key, added) => `marked this as ${added ? "" : "no longer "}related to ${key}`,
  duplicate_of: (key, added) => `marked this as ${added ? "" : "no longer "}a duplicate of ${key}`,
  duplicated_by: (key, added) => `marked ${key} as ${added ? "" : "no longer "}a duplicate of this`,
};

function describePlace(from: Placement, to: Placement, isShort: boolean): string {
  if (!to) {
    return `took it out of the project ${from?.project.name ?? ""}`;
  }
  if (from?.project.id === to.project.id) {
    return to.milestone
      ? `moved it to the milestone ${to.milestone.name}`
      : `took it out of the milestone ${from.milestone?.name ?? ""}`;
  }
  const place = `${to.project.name}${to.milestone ? `, milestone ${to.milestone.name}` : ""}`;
  return isShort || !from
    ? `moved it to the project ${place}`
    : `moved it from the project ${from.project.name} to ${place}`;
}

/** What somebody did with the customer of a project or an issue. */
export function describeCustomer(
  from: CustomerName | null,
  to: CustomerName | null,
  isShort = false,
): string {
  if (!to) {
    return `removed the customer ${from?.name ?? ""}`;
  }
  return isShort || !from
    ? `set the customer to ${to.name}`
    : `changed the customer from ${from.name} to ${to.name}`;
}

function describeDeal(from: CustomerName | null, to: CustomerName | null, isShort: boolean) {
  if (!to) {
    return `took it out of the deal ${from?.name ?? ""}`;
  }
  if (!from) {
    return `added it to the deal ${to.name}`;
  }
  return isShort
    ? `moved it to the deal ${to.name}`
    : `moved it from the deal ${from.name} to ${to.name}`;
}

function describePriority(from: IssuePriority, to: IssuePriority, isShort: boolean) {
  if (to === "none") {
    return `removed the priority ${priorityName[from]}`;
  }
  return isShort || from === "none"
    ? `set priority to ${priorityName[to]}`
    : `changed priority from ${priorityName[from]} to ${priorityName[to]}`;
}

function describeDueDay(from: string | null, to: string | null, isShort: boolean) {
  const before = isShort || !from ? null : formatDay(from, true);
  if (!to) {
    return before ? `removed the due day of ${before}` : "removed the due day";
  }
  const after = formatDay(to, true);
  return before ? `changed the due day from ${before} to ${after}` : `set the due day to ${after}`;
}

/** With `isShort` only what a property became, and not what it was. */
export function describeActivity(line: IssueEvent, prefix: string, isShort = false): string {
  const who = line.by.name;
  switch (line.kind) {
    case "created":
      return `${who} created this issue`;
    case "title":
      return `${who} renamed it from “${line.from}” to “${line.to}”`;
    case "text":
      return `${who} changed the text`;
    case "status":
      return isShort
        ? `${who} moved it to ${statusName[line.to]}`
        : `${who} moved it from ${statusName[line.from]} to ${statusName[line.to]}`;
    case "priority":
      return `${who} ${describePriority(line.from, line.to, isShort)}`;
    case "assignee":
      if (!line.to) {
        return `${who} took it from ${line.from?.name ?? ""}`;
      }
      return isShort || !line.from
        ? `${who} assigned it to ${line.to.name}`
        : `${who} changed the assignee from ${line.from.name} to ${line.to.name}`;
    case "agent":
      if (line.from && line.to && !isShort) {
        return `${who} changed the agent from ${line.from.name} to ${line.to.name}`;
      }
      return line.to
        ? `${who} gave it to ${line.to.name}`
        : `${who} took it from ${line.from?.name ?? ""}`;
    case "due":
      return `${who} ${describeDueDay(line.from, line.to, isShort)}`;
    case "label":
      return `${who} ${line.added ? "added" : "removed"} the label ${line.label.name}`;
    case "project":
      return `${who} ${describePlace(line.from, line.to, isShort)}`;
    case "deal":
      return `${who} ${describeDeal(line.from, line.to, isShort)}`;
    case "customer":
      return `${who} ${describeCustomer(line.from, line.to, isShort)}`;
    case "assignee_left":
      return `${line.who.name} left the workspace, so this issue has no assignee`;
    case "relation":
      return `${who} ${relationText[line.side](issueKey(prefix, line.number), line.added)}`;
    case "trashed":
      return `${who} moved it to Trash`;
    case "restored":
      return `${who} restored it from Trash`;
  }
}

export const CUSTOMER_GONE = "This company is no longer there. Your change was not saved.";

/** Why an agent cannot start. */
export const NO_MODEL =
  "An agent you chose has no model to work with. Pick one in its settings, or in its thread if it has one here. Nothing was saved.";

/**
 * Whether a line can say why a change was refused. Of all relations only “duplicate of” can be, after
 * another original or status.
 */
function concerns(line: IssueEvent, change: NonNullable<ReturnType<typeof partOf>>): boolean {
  switch (line.kind) {
    case "relation":
      return (
        (change.property === "parent" && line.side === "parent") ||
        (change.property === "relation" && line.side === "duplicate_of")
      );
    case "label":
      return change.property === "label" && !line.added && line.label.id === change.from;
    case "assignee_left":
      return change.property === "assignee";
    case "status":
      return change.property === "status" || change.property === "relation";
    default:
      return line.kind === change.property;
  }
}

/** Why the server finds a change not valid, for what could be gone by then. */
const missing: Partial<Record<NonNullable<ReturnType<typeof partOf>>["property"], string>> = {
  label: "Someone deleted this label. Your change was not saved.",
  project: "That project or milestone is no longer there. Your change was not saved.",
  customer: CUSTOMER_GONE,
  deal: "That deal is no longer there. Your change was not saved.",
  agent: "You can’t use this agent any more. Your change was not saved.",
  parent: "That issue is no longer there. Your change was not saved.",
  relation: "That issue is no longer there. Your change was not saved.",
};

/** Why a change was not saved. What someone else did instead comes from the newest line about it. */
export function describeIssueRefusal(
  error: Error,
  input: ChangeIssueInput | "trash",
  activity: Array<IssueActivity>,
  prefix: string,
): string {
  const change = input === "trash" ? null : partOf(input);
  const code = codeOf(error);
  if (code === "not_found") {
    return "Someone moved this issue to Trash.";
  }
  if (code === "model_removed") {
    return NO_MODEL;
  }
  if (code === "invalid" && change) {
    return missing[change.property] ?? explain(error);
  }
  if (code !== "changed_elsewhere" || !change) {
    return explain(error);
  }
  const line = activity
    .filter((each) => each.kind !== "comment")
    .findLast((each) => concerns(each, change));
  return `${line ? describeActivity(line, prefix, true) : "This changed elsewhere"}. Your change was not saved.`;
}
