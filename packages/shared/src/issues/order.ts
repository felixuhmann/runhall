import { dayAfter } from "../days.ts";
import type { ProjectChoice } from "../projects/project.ts";
import { customerOf } from "./customer.ts";
import type { Places } from "./customer.ts";
import type { IssueFilter, IssueArrangement, IssueOrder } from "./filter.ts";
import { isOpen } from "./status.ts";
import type { IssueSummary } from "./status.ts";

export const NONE = "none";

/** Whoever looks, when, and what an issue alone does not say. */
export interface Looker extends Places {
  /** Null when nobody is `me`. */
  me: string | null;
  /** The day it is in the time zone of the workspace. */
  today: string;
  projects: ReadonlyMap<string, ProjectChoice>;
}

/** Monday and Sunday of the week around a day. */
export function weekOf(day: string): [string, string] {
  const sinceMonday = (new Date(day).getUTCDay() + 6) % 7;
  return [dayAfter(day, -sinceMonday), dayAfter(day, 6 - sinceMonday)];
}

export type Due = Pick<IssueSummary, "dueOn" | "status">;
export const isLate = ({ dueOn, status }: Due, today: string) =>
  dueOn !== null && isOpen(status) && dueOn < today;

export function isDue(
  { dueOn, status }: Due,
  when: IssueFilter["due"][number],
  today: string,
): boolean {
  if (when === NONE) {
    return dueOn === null;
  }
  if (when === "overdue") {
    return isLate({ dueOn, status }, today);
  }
  const [monday, sunday] = weekOf(today);
  return dueOn !== null && isOpen(status) && monday <= dueOn && dueOn <= sunday;
}

export const passes = <Value>(allowed: Array<Value>, test: (value: Value) => boolean) =>
  allowed.length === 0 || allowed.some(test);

export function matches(
  issue: IssueSummary,
  { status, priority, assignee, agent, label, project, deal, customer, due }: IssueFilter,
  looker: Looker,
): boolean {
  const { me, today } = looker;
  const userId = issue.assignee?.userId ?? null;
  return (
    passes(status, (value) => value === issue.status) &&
    passes(priority, (value) => value === issue.priority) &&
    passes(assignee, (value) =>
      value === NONE
        ? userId === null
        : userId !== null && userId === (value === "me" ? me : value),
    ) &&
    passes(agent, (value) => value === (issue.agentId ?? NONE)) &&
    passes(label, (value) =>
      value === NONE ? issue.labelIds.length === 0 : issue.labelIds.includes(value),
    ) &&
    passes(project, (value) => value === (issue.assignment?.projectId ?? NONE)) &&
    passes(deal, (value) =>
      value === "any"
        ? issue.dealId !== null && looker.deals.get(issue.dealId)?.state === "open"
        : value === (issue.dealId ?? NONE),
    ) &&
    passes(customer, (value) => value === (customerOf(issue, looker) ?? NONE)) &&
    passes(due, (value) => isDue(issue, value, today))
  );
}

export const matchesAll = (issue: IssueSummary, filters: Array<IssueFilter>, looker: Looker) =>
  filters.every((filter) => matches(issue, filter, looker));

/** The issues that fit, in their order. */
export const inOrder = (
  issues: Array<IssueSummary>,
  { filters, order }: Pick<IssueArrangement, "filters" | "order">,
  looker: Looker,
): Array<IssueSummary> =>
  issues.filter((issue) => matchesAll(issue, filters, looker)).toSorted(ORDERS[order]);

export const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;

/** Ten digits for every number, and smaller ones for newer issues. */
const newestFirst = (number: number) => 6_000_000_000 - number;
/** Compared as text. Two issues with the same position still differ in their numbers. */
export const manualKey = ({ position, number }: IssueSummary) =>
  `${position ?? ""}${newestFirst(number)}`;

export const compare = <Value extends string | number>(one: Value, other: Value) =>
  one < other ? -1 : one > other ? 1 : 0;
const byNumber = (one: IssueSummary, other: IssueSummary) => other.number - one.number;
const ORDERS: Record<IssueOrder, (one: IssueSummary, other: IssueSummary) => number> = {
  priority: (one, other) =>
    PRIORITIES.indexOf(one.priority) - PRIORITIES.indexOf(other.priority) || byNumber(one, other),
  manual: (one, other) => compare(manualKey(one), manualKey(other)),
  newest: byNumber,
  // No day sorts after every day.
  due: (one, other) => compare(one.dueOn ?? "~", other.dueOn ?? "~") || byNumber(one, other),
};

/** The open follow-ups of each deal, the one that is due first at the beginning. */
export function followUpsIn(
  issues: Array<IssueSummary>,
): ReadonlyMap<string, [IssueSummary, ...Array<IssueSummary>]> {
  const known = new Map<string, [IssueSummary, ...Array<IssueSummary>]>();
  for (const issue of issues.toSorted(ORDERS.due)) {
    if (issue.dealId !== null && isOpen(issue.status)) {
      const others = known.get(issue.dealId);
      if (others) {
        others.push(issue);
      } else {
        known.set(issue.dealId, [issue]);
      }
    }
  }
  return known;
}
