import { z } from "zod";
import { compare } from "../compare.ts";
import { dayAfter } from "../days.ts";
import type { NamedAgent } from "../names.ts";
import { isOpenProject } from "../projects/project.ts";
import { customerOf } from "./customer.ts";
import { NONE } from "./filter.ts";
import type { IssueArrangement, IssueFilter, IssueGroup, IssueLayout } from "./filter.ts";
import { PRIORITIES, inOrder, isDue, manualKey, passes, weekOf } from "./order.ts";
import type { Due, Looker } from "./order.ts";
import { isOpen } from "./status.ts";
import type { IssueStatus, IssueSummary } from "./status.ts";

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
