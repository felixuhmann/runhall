import { arrange, matches, todayIn } from "@company/shared";
import type { FilterContext, IssueSummary, Label, Member } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useShell } from "@/hooks/use-shell";
import { arrangementOf, issuePath, useIssueAddress } from "@/lib/issues";
import { issuesQuery, peopleQuery } from "@/lib/queries";

const noMembers: Array<Member> = [];
const noLabels: Array<Label> = [];

/** The list that the address names, for its own screen and for an issue that was opened from it. */
export function useIssueList() {
  const { me, workspace } = useShell();
  const [address, setAddress] = useIssueAddress();
  const query = useQuery(issuesQuery(workspace.id));
  const members = useQuery(peopleQuery(workspace.id)).data?.members ?? noMembers;
  const labels = query.data?.labels ?? noLabels;
  // Looks at the clock with every answer, so that an open list notices midnight.
  const today = todayIn(workspace.timeZone, new Date(query.dataUpdatedAt));
  const context = useMemo<FilterContext>(
    () => ({
      me: me.user.id,
      today,
      names: new Map([
        ...members.map(({ userId, name }) => [userId, name] as const),
        ...labels.map(({ id, name }) => [id, name] as const),
      ]),
    }),
    [me.user.id, today, members, labels],
  );
  const { data } = query;
  const groups = useMemo(
    () => data && arrange(data.issues, arrangementOf(address), context),
    [data, address, context],
  );
  /** Opens an issue with the way back to this list, if it stands in it. */
  const pathOf = (issue: IssueSummary) =>
    issuePath(
      workspace.id,
      issue.number,
      arrangementOf(address).filters.every((filter) => matches(issue, filter, context))
        ? address
        : undefined,
    );
  return { address, setAddress, query, groups, members, labels, names: context.names, pathOf };
}
export type ShownIssues = ReturnType<typeof useIssueList>;
