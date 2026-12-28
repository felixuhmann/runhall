import { isOpen, issueKey } from "@company/shared";
import type {
  ChangeIssueInput,
  IssueActivity,
  IssueList,
  IssuePriority,
  IssueSide,
  IssueStatus,
  IssueSummary,
} from "@company/shared";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { codeOf } from "./api.ts";
import { explain } from "./messages.ts";

export const statusName: Record<IssueStatus, string> = {
  backlog: "Backlog",
  todo: "To do",
  in_progress: "In progress",
  in_review: "In review",
  done: "Done",
  canceled: "Canceled",
  duplicate: "Duplicate",
};

export const priorityName: Record<IssuePriority, string> = {
  none: "No priority",
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
};

export const NOBODY = "No assignee";

export type View = "mine" | "active" | "backlog" | "all";

export const viewName: Record<View | "trash", string> = {
  mine: "My issues",
  active: "Active",
  backlog: "Backlog",
  all: "All",
  trash: "Trash",
};

const view = parseAsStringLiteral(["mine", "active", "backlog", "all", "trash"]).withDefault(
  "active",
);

/** The list that is open, or the one that an open issue was found in. */
export const useIssueView = () => useQueryState("view", view)[0];

export const issuesPath = (workspaceId: string, view: View | "trash" = "active") =>
  `/w/${workspaceId}/issues${view === "active" ? "" : `?view=${view}`}`;

/** Only the number, so that a link outlives a change of the prefix. */
export const issuePath = (workspaceId: string, number: number, view: View = "active") =>
  `/w/${workspaceId}/issues/${number}${view === "active" ? "" : `?view=${view}`}`;

const STATUSES: ReadonlyArray<IssueStatus> = [
  "in_review",
  "in_progress",
  "todo",
  "backlog",
  "done",
  "canceled",
  "duplicate",
];

export const fits = (
  view: View,
  { status, assignee }: Pick<IssueSummary, "status" | "assignee">,
  userId: string,
) => {
  switch (view) {
    case "mine":
      return assignee?.userId === userId && isOpen(status);
    case "active":
      return isOpen(status) && status !== "backlog";
    case "backlog":
      return status === "backlog";
    case "all":
      return true;
  }
};

/** What a view shows, in its order. `issues` come with the newest first. */
export function groupsIn(view: View, issues: Array<IssueSummary>, userId: string) {
  const shown = issues.filter((issue) => fits(view, issue, userId));
  return STATUSES.flatMap((status) => {
    const group = shown.filter((issue) => issue.status === status);
    return group.length > 0 ? [{ status, issues: group }] : [];
  });
}

export function placeIn(view: View, issues: Array<IssueSummary>, userId: string, number: number) {
  const shown = groupsIn(view, issues, userId).flatMap((group) => group.issues);
  const index = shown.findIndex((issue) => issue.number === number);
  return index === -1
    ? null
    : {
        position: index + 1,
        count: shown.length,
        previous: shown[index - 1]?.number,
        next: shown[index + 1]?.number,
      };
}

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
    issues: [...issues.values()].toSorted((one, other) => other.number - one.number),
    gone: [],
  };
}

/** What someone who leaves should know, or nothing when it does not concern them. */
export function describeLeaving(who: string, issues: Array<IssueSummary>, userId: string) {
  const count = issues.filter((issue) => fits("mine", issue, userId)).length;
  return count === 0
    ? ""
    : ` ${who} assigned ${count === 1 ? "1 open issue. It" : `${count} open issues. They`} will have no assignee.`;
}

const dayAndMonth = { day: "numeric", timeZone: "UTC" } as const;
const short = new Intl.DateTimeFormat("en-GB", { ...dayAndMonth, month: "short" });
const long = new Intl.DateTimeFormat("en-GB", { ...dayAndMonth, month: "long" });
const withYear = new Intl.DateTimeFormat("en-GB", {
  ...dayAndMonth,
  month: "short",
  year: "numeric",
});

/** Such as 5 Jan, or 5 January when `isLong`. Another year than this one is named. */
export function formatDay(day: string, isLong = false, now = new Date()): string {
  const isThisYear = day.startsWith(`${now.getFullYear()}-`);
  return (isThisYear ? (isLong ? long : short) : withYear).format(new Date(day));
}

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
      if (line.to === "none") {
        return `${who} removed the priority ${priorityName[line.from]}`;
      }
      return isShort || line.from === "none"
        ? `${who} set priority to ${priorityName[line.to]}`
        : `${who} changed priority from ${priorityName[line.from]} to ${priorityName[line.to]}`;
    case "assignee":
      if (!line.to) {
        return `${who} took it from ${line.from?.name ?? ""}`;
      }
      return isShort || !line.from
        ? `${who} assigned it to ${line.to.name}`
        : `${who} changed the assignee from ${line.from.name} to ${line.to.name}`;
    case "due":
      if (!line.to) {
        return isShort || !line.from
          ? `${who} removed the due day`
          : `${who} removed the due day of ${formatDay(line.from, true)}`;
      }
      return isShort || !line.from
        ? `${who} set the due day to ${formatDay(line.to, true)}`
        : `${who} changed the due day from ${formatDay(line.from, true)} to ${formatDay(line.to, true)}`;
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

/**
 * Whether a line can say why a change was refused. Of all relations only “duplicate of” can be, after
 * another original or status.
 */
function concerns(line: IssueEvent, property: ChangeIssueInput["property"]): boolean {
  switch (line.kind) {
    case "relation":
      return (
        (property === "parent" && line.side === "parent") ||
        (property === "relation" && line.side === "duplicate_of")
      );
    case "assignee_left":
      return property === "assignee";
    case "status":
      return property === "status" || property === "relation";
    default:
      return line.kind === property;
  }
}

/** Why a change was not saved. What someone else did instead comes from the newest line about it. */
export function describeRefusal(
  error: Error,
  { property }: ChangeIssueInput,
  activity: Array<IssueActivity>,
  prefix: string,
): string {
  const code = codeOf(error);
  if (code === "invalid" && (property === "parent" || property === "relation")) {
    return "That issue is no longer there. Your change was not saved.";
  }
  if (code !== "changed_elsewhere") {
    return explain(error);
  }
  const line = activity
    .filter((it) => it.kind !== "comment")
    .findLast((event) => concerns(event, property));
  return `${line ? describeActivity(line, prefix, true) : "This changed elsewhere"}. Your change was not saved.`;
}
