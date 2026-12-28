import { arrange, matchesAll, namesIn } from "@company/shared";
import type { IssueSummary, Label, Looker, Member } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useShell } from "@/hooks/use-shell";
import { arrangementOf, issuePath, lookerAt, useIssueAddress } from "@/lib/issues";
import { issuesQuery, peopleQuery } from "@/lib/queries";
import { tiesIn } from "@/lib/relations";

const noMembers: Array<Member> = [];
const noLabels: Array<Label> = [];

/** The list that the address names, for its own screen and for an issue that was opened from it. */
export function useIssueList() {
  const { me, workspace } = useShell();
  const [address, setAddress] = useIssueAddress();
  const query = useQuery(issuesQuery(workspace.id));
  const members = useQuery(peopleQuery(workspace.id)).data?.members ?? noMembers;
  const labels = query.data?.labels ?? noLabels;
  const { data, dataUpdatedAt } = query;
  const { me: userId, today } = lookerAt(me, workspace, dataUpdatedAt);
  const looker = useMemo<Looker>(() => ({ me: userId, today }), [userId, today]);
  const names = useMemo(
    () => namesIn(data?.issues ?? [], members, labels),
    [data, members, labels],
  );
  const ties = useMemo(() => tiesIn(data?.issues ?? []), [data]);
  const groups = useMemo(
    () => data && arrange(data.issues, arrangementOf(address), looker, names),
    [data, address, looker, names],
  );
  /** Opens an issue with the way back to this list, if it stands in it. */
  const pathOf = (issue: IssueSummary) =>
    issuePath(
      workspace.id,
      issue.number,
      matchesAll(issue, arrangementOf(address).filters, looker) ? address : undefined,
    );
  return { address, setAddress, query, groups, members, labels, names, ties, pathOf };
}
export type ShownIssues = ReturnType<typeof useIssueList>;
