import { z } from "zod";
import { compare } from "../compare.ts";
import { dayAfter } from "../days.ts";
import { namedAgent, customerName, label as issueLabel } from "../names.ts";
import type { NamedAgent } from "../names.ts";
import { id } from "../primitives.ts";
import { isOpenProject, projectChoice } from "../projects/project.ts";
import { savedViewOf } from "../views/saved-view.ts";
import { customerOf } from "./customer.ts";
import { dealChoice } from "./issue.ts";
import { NONE, weekOf, manualKey, passes, isDue, PRIORITIES, inOrder } from "./order.ts";
import type { Due, Looker } from "./order.ts";
import { isOpen, issuePriority, issueStatus, issueSummary } from "./status.ts";
import type { IssueStatus, IssueSummary } from "./status.ts";

/** Values of one field are alternatives, and all fields have to fit. An empty field allows everything. */
export const issueFilter = z.object({
  status: z.array(issueStatus),
  priority: z.array(issuePriority),
  /** `me` is whoever looks, so that a filter means the same for everyone it is sent to. */
  assignee: z.array(z.union([z.enum(["me", NONE]), id])),
  agent: z.array(z.union([z.literal(NONE), id])),
  label: z.array(z.union([z.literal(NONE), id])),
  project: z.array(z.union([z.literal(NONE), id])),
  /** `any` are the follow-ups of open deals. */
  deal: z.array(z.union([z.enum(["any", NONE]), id])),
  customer: z.array(z.union([z.literal(NONE), id])),
  due: z.array(z.enum(["overdue", "week", NONE])),
});
export type IssueFilter = z.infer<typeof issueFilter>;
export const dueName: Record<IssueFilter["due"][number], string> = {
  overdue: "Overdue",
  week: "Due this week",
  none: "No due day",
};
export const noFilter: IssueFilter = {
  status: [],
  priority: [],
  assignee: [],
  agent: [],
  label: [],
  project: [],
  deal: [],
  customer: [],
  due: [],
};

export const issueGroup = z.enum([
  "status",
  "priority",
  "assignee",
  "agent",
  "label",
  "project",
  "customer",
  "due",
]);
export type IssueGroup = z.infer<typeof issueGroup>;
export const issueOrder = z.enum(["priority", "manual", "newest", "due"]);
export type IssueOrder = z.infer<typeof issueOrder>;
export const issueLayout = z.enum(["list", "board"]);
export type IssueLayout = z.infer<typeof issueLayout>;
const issueArrangement = z.object({
  /** An issue has to fit all of them, such as that of a view and that of the person. */
  filters: z.array(issueFilter),
  group: issueGroup,
  order: issueOrder,
  layout: issueLayout,
});
export type IssueArrangement = z.infer<typeof issueArrangement>;

export const issueView = z.enum(["mine", "active", "backlog", "all"]);
export type IssueView = z.infer<typeof issueView>;
export const VIEW_FILTER: Record<IssueView, IssueFilter> = {
  mine: { ...noFilter, status: issueStatus.options.filter(isOpen), assignee: ["me"] },
  active: { ...noFilter, status: ["todo", "in_progress", "in_review"] },
  backlog: { ...noFilter, status: ["backlog"] },
  all: noFilter,
};

/**
 * How a view shows issues. `view` is the one it began from, and an issue has to fit both.
 * It is stored, so a change to it or to a filter needs a migration of `saved_view.settings`.
 */
export const issueViewSettings = issueFilter.extend({
  view: issueView,
  group: issueGroup,
  order: issueOrder,
  layout: issueLayout,
});
export type IssueViewSettings = z.infer<typeof issueViewSettings>;
export const savedIssueView = savedViewOf("issue", issueViewSettings);
export type SavedIssueView = z.infer<typeof savedIssueView>;

/** Where a list ends, for asking what changed after it. Digits that always fit the database. */
const cursor = z.string().regex(/^\d{1,18}$/u);
export const issuesInput = z.object({ since: cursor.nullable() });
export const issueList = z.object({
  cursor,
  /** Whether these are all there are, or only what changed. */
  all: z.boolean(),
  issuePrefix: z.string(),
  issues: z.array(issueSummary),
  gone: z.array(id),
  /** Always all of the workspace, by name. */
  labels: z.array(issueLabel),
  /** Always all that work on an issue here, also those that the caller cannot use. */
  agents: z.array(namedAgent),
  /** Always all that are not in Trash, by name. */
  projects: z.array(projectChoice),
  /** Always those that an issue stands on, by name, without those in Trash. */
  deals: z.array(dealChoice),
  /** Always those that these projects, these deals or an issue have as customer, by name, without those in Trash. */
  companies: z.array(customerName),
  /** Always all of the workspace, by name. */
  views: z.array(savedIssueView),
});
export type IssueList = z.infer<typeof issueList>;

/** Where an issue stands by its due day. What is closed is due no more. */
export const dueGroup = z.enum(["overdue", "today", "tomorrow", "week", "later", NONE, "closed"]);
type DueGroup = z.infer<typeof dueGroup>;
export const dueGroupName: Record<DueGroup, string> = {
  overdue: "Overdue",
  today: "Today",
  tomorrow: "Tomorrow",
  week: "This week",
  later: "Later",
  none: "No day",
  closed: "Closed",
};
function dueGroupOf({ dueOn, status }: Due, today: string): DueGroup {
  if (!isOpen(status)) {
    return "closed";
  }
  if (dueOn === null) {
    return NONE;
  }
  if (dueOn <= today) {
    return dueOn === today ? "today" : "overdue";
  }
  if (dueOn === dayAfter(today, 1)) {
    return "tomorrow";
  }
  return dueOn <= weekOf(today)[1] ? "week" : "later";
}
/** The due day of an issue that comes into this group. Undefined when the group has no single one. */
export function dayIn(group: DueGroup, today: string): string | null | undefined {
  switch (group) {
    case "today":
      return today;
    case "tomorrow":
      return dayAfter(today, 1);
    case NONE:
      return null;
    default:
      return undefined;
  }
}

/** What people, agents and the rest are called, by their ID. Who left has only the name on their issues. */
export const namesIn = (
  issues: Array<IssueSummary>,
  members: Array<{ userId: string; name: string }>,
  agents: Array<NamedAgent>,
  things: Array<{ id: string; name: string }>,
): ReadonlyMap<string, string> =>
  new Map([
    ...[...issues.flatMap(({ assignee }) => assignee ?? []), ...members].map(
      ({ userId, name }) => [userId, name] as const,
    ),
    ...[...agents, ...things].map((named) => [named.id, named.name] as const),
  ]);

/** A list begins with what is nearly done, and a board follows the work from left to right. */
const STATUSES: Record<IssueLayout, ReadonlyArray<IssueStatus>> = {
  list: ["in_review", "in_progress", "todo", "backlog", "done", "canceled", "duplicate"],
  board: ["backlog", "todo", "in_progress", "in_review", "done", "canceled", "duplicate"],
};

/** The shortest digits that sort after the issue above and before the one below, for any number. */
export function positionBetween(above?: IssueSummary, below?: IssueSummary): string {
  const low = above ? manualKey(above) : "";
  let high = below ? manualKey(below) : "";
  let digits = "";
  for (let index = 0; ; index += 1) {
    const least = Number(low[index] ?? 0);
    const most = Number(high[index] ?? 10);
    if (most - least > 1) {
      return digits + Math.floor((least + most) / 2);
    }
    digits += least;
    if (most > least) {
      high = "";
    }
  }
}

/** `key` is a status, a priority, a `DueGroup`, or the ID of a person, an agent, a label, a project or a company. Without one it is `none`. */
export interface ArrangedGroup {
  key: string;
  /** That of whom or what the ID names. All other keys have words of their own. */
  name: string | null;
  issues: Array<IssueSummary>;
}

function keysOf(issue: IssueSummary, group: IssueGroup, looker: Looker) {
  const { status, priority, assignee, agentId, labelIds, assignment } = issue;
  switch (group) {
    case "status":
      return [status];
    case "priority":
      return [priority];
    case "assignee":
      return [assignee?.userId ?? NONE];
    case "agent":
      return [agentId ?? NONE];
    case "label":
      return labelIds.length > 0 ? labelIds : [NONE];
    case "project":
      return [assignment?.projectId ?? NONE];
    case "customer":
      return [customerOf(issue, looker) ?? NONE];
    case "due":
      return [dueGroupOf(issue, looker.today)];
  }
}

/** The columns that a board shows also while they are empty: what someone works on, and for whom. */
function columnsOf(group: IssueGroup, projects: Looker["projects"]) {
  const open = [...projects.values()].filter(({ status }) => isOpenProject(status));
  switch (group) {
    case "project":
      return [...open.map(({ id: projectId }) => projectId), NONE];
    case "customer":
      return [...open.flatMap(({ companyId }) => companyId ?? []), NONE];
    default:
      return [];
  }
}

/** Whether an issue that moves into an empty column can still be seen there. */
function isAllowed(filter: IssueFilter, group: IssueGroup, key: string, today: string) {
  if (group === "due") {
    const dueOn = dayIn(dueGroup.parse(key), today);
    return (
      dueOn !== undefined &&
      passes(filter.due, (when) => isDue({ dueOn, status: "todo" }, when, today))
    );
  }
  const allowed: ReadonlyArray<string> = filter[group];
  return allowed.length === 0 || allowed.includes(key);
}

const alphabet = new Intl.Collator("en");

/** The groups that are always the same, in their order. Null when they come from the issues. */
function fixedKeys(
  group: IssueArrangement["group"],
  layout: IssueArrangement["layout"],
): ReadonlyArray<string> | null {
  if (group === "status") {
    return STATUSES[layout];
  }
  if (group === "priority") {
    return PRIORITIES;
  }
  return group === "due" ? dueGroup.options : null;
}

/**
 * What a list or a board shows, in its order. An issue with two labels stands in both of their groups.
 * Empty groups are left out, except for the columns of a board that a card could move to.
 */
export function arrange(
  issues: Array<IssueSummary>,
  { filters, group, order, layout }: IssueArrangement,
  looker: Looker,
  names: ReadonlyMap<string, string>,
): Array<ArrangedGroup> {
  const groups = new Map<string, Array<IssueSummary>>();
  const fixed = fixedKeys(group, layout);
  if (layout === "board") {
    for (const key of fixed ?? columnsOf(group, looker.projects)) {
      if (filters.every((filter) => isAllowed(filter, group, key, looker.today))) {
        groups.set(key, []);
      }
    }
  }
  for (const issue of inOrder(issues, { filters, order }, looker)) {
    for (const key of keysOf(issue, group, looker)) {
      const known = groups.get(key);
      if (known) {
        known.push(issue);
      } else {
        groups.set(key, [issue]);
      }
    }
  }
  const keys = fixed
    ? fixed.filter((key) => groups.has(key))
    : [...groups.keys()].toSorted(
        (one, other) =>
          Number(one === NONE) - Number(other === NONE) ||
          alphabet.compare(names.get(one) ?? "", names.get(other) ?? "") ||
          compare(one, other),
      );
  return keys.map((key) => ({
    key,
    name: names.get(key) ?? null,
    issues: groups.get(key) ?? [],
  }));
}

/** Every issue once, as someone comes across it. */
export const flat = (groups: Array<ArrangedGroup>): Array<IssueSummary> => [
  ...new Set(groups.flatMap((group) => group.issues)),
];
