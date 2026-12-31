import { dayIn, dueGroup } from "@company/shared";
import type { IssueArrangement, IssueGroup, IssueSummary, Member } from "@company/shared";

/**
 * Whether nobody can add an issue to a group or move one there. Someone who left gets nothing more,
 * an agent would start to work, which costs money, and which day of several an issue should get is
 * not clear.
 */
export function isClosedGroup(
  group: IssueGroup,
  key: string,
  members: Array<Pick<Member, "userId">>,
  today: string,
): boolean {
  switch (group) {
    case "agent":
      return true;
    case "due":
      return dayIn(dueGroup.parse(key), today) === undefined;
    case "assignee":
      return key !== "none" && !members.some(({ userId }) => userId === key);
    default:
      return false;
  }
}

/** Whether an issue can go from one group to another one that is open, or to a place in its own. */
export function canMove(
  { group, order }: Pick<IssueArrangement, "group" | "order">,
  issue: Pick<IssueSummary, "labelIds">,
  from: string,
  to: string,
): boolean {
  if (from === to) {
    return order === "manual";
  }
  // What is closed is due no more, whatever its day is.
  if (group === "due" && from === "closed") {
    return false;
  }
  // Which of its labels it should lose is not clear.
  return !(group === "label" && to === "none" && issue.labelIds.length > 1);
}
