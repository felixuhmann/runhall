import type { ArrangedGroup, IssueSummary } from "@company/shared";
import { toast } from "sonner";
import type { IssueEdit } from "@/features/issues/api/mutations";
import { canMove, isClosedGroup } from "@/features/issues/model/drop";
import { moveIssue } from "@/features/issues/model/move";
import { whyGiven } from "@/features/issues/model/wording";
import { useDrag } from "@/hooks/use-drag";
import type { ShownIssues } from "./use-issue-list.ts";

/** Moves an issue to another group, or by hand to a place in one. */
export function useIssueDrag(
  { address, members, looker, names }: ShownIssues,
  running: ReadonlySet<string>,
  onMove: (edit: IssueEdit) => void,
) {
  const isClosed = ({ key }: ArrangedGroup) =>
    isClosedGroup(address.group, key, members, looker.today);
  const place = (issue: IssueSummary, from: string, to: ArrangedGroup, index: number) => {
    const why =
      address.group === "customer" && from !== to.key ? whyGiven(issue, looker, names) : null;
    if (why) {
      toast.info(why);
      return;
    }
    const input = moveIssue(address, issue, from, to, index, looker.today);
    if (input) {
      onMove({ issue, input });
    }
  };
  const drag = useDrag({
    placesIn: address.order === "manual" ? ({ issues }: ArrangedGroup) => issues : null,
    canDrop: (issue, from, to) =>
      !running.has(issue.id) &&
      (from === to.key || !isClosed(to)) &&
      canMove(address, issue, from, to.key),
    onDrop: place,
  });
  return { drag, place, isClosed };
}
