import {
  dayIn,
  dueGroup,
  flat,
  issuePriority,
  issueStatus,
  positionBetween,
} from "@company/shared";
import type {
  ArrangedGroup,
  Assignment,
  ChangeIssueInput,
  GroupChange,
  IssueArrangement,
  IssueGroup,
  IssueSummary,
} from "@company/shared";
import { placeAmong } from "@/lib/place-among";

export const idOf = (key: string) => (key === "none" ? null : key);

/** Another project has other milestones, so an issue comes there without one. */
export const assignmentTo = (projectId: string | null): Assignment =>
  projectId === null ? null : { projectId, milestoneId: null };

/**
 * How an issue has to change to stand in another group. Null when it stands there already, for
 * another agent, which would start to work, and for a group of several days.
 */
function groupChange(
  group: IssueGroup,
  issue: IssueSummary,
  from: string,
  to: string,
  today: string,
): GroupChange | null {
  if (from === to) {
    return null;
  }
  switch (group) {
    case "status":
      return { property: "status", from: issue.status, to: issueStatus.parse(to) };
    case "priority":
      return { property: "priority", from: issue.priority, to: issuePriority.parse(to) };
    case "assignee":
      return { property: "assignee", from: issue.assignee?.userId ?? null, to: idOf(to) };
    case "label":
      return { property: "label", from: idOf(from), to: idOf(to) };
    case "agent":
      return null;
    case "project":
      return { property: "project", from: issue.assignment, to: assignmentTo(idOf(to)) };
    case "customer":
      return { property: "customer", from: idOf(from), to: idOf(to) };
    case "due": {
      const day = dayIn(dueGroup.parse(to), today);
      return day === undefined ? null : { property: "due", from: issue.dueOn, to: day };
    }
  }
}

/**
 * What moving an issue changes, or null when that is nothing. `index` counts the other issues of the
 * group that will stand above it, and matters only in the order by hand.
 */
export function moveIssue(
  { group, order }: Pick<IssueArrangement, "group" | "order">,
  issue: IssueSummary,
  from: string,
  to: ArrangedGroup,
  index: number,
  today: string,
): ChangeIssueInput | null {
  const change = groupChange(group, issue, from, to.key, today);
  if (order !== "manual") {
    return change;
  }
  if (!change && to.issues[index]?.id === issue.id) {
    return null;
  }
  const others = to.issues.filter(({ id }) => id !== issue.id);
  return {
    property: "position",
    to: positionBetween(others[index - 1], others[index]),
    change,
  };
}

/** Where an issue stands among those of a list, and what is beside it. */
export function placeIn(groups: Array<ArrangedGroup>, number: number) {
  return placeAmong(
    flat(groups).map((issue) => issue.number),
    number,
  );
}
