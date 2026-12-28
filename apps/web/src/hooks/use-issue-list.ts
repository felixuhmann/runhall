import { arrange, matchesAll, namesIn } from "@company/shared";
import type {
  IssueSummary,
  Label,
  Looker,
  Member,
  NamedAgent,
  ProjectChoice,
} from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useShell } from "@/hooks/use-shell";
import { arrangementOf, issuePath, lookerAt, startIn, useIssueAddress } from "@/lib/issues";
import { agentsQuery, issuesQuery, peopleQuery } from "@/lib/queries";
import { tiesIn } from "@/lib/relations";

const noMembers: Array<Member> = [];
const noLabels: Array<Label> = [];
const noProjects: Array<ProjectChoice> = [];

/** The list that the address names, for its own screen and for an issue that was opened from it. */
export function useIssueList() {
  const { me, workspace } = useShell();
  const query = useQuery(issuesQuery(workspace.id));
  const opened = useIssueAddress(query.data?.views);
  const { address, isThere } = opened;
  const members = useQuery(peopleQuery(workspace.id)).data?.members ?? noMembers;
  const labels = query.data?.labels ?? noLabels;
  const projects = query.data?.projects ?? noProjects;
  // As often as the issues, so that nobody is offered an agent that is gone.
  const usable = useQuery({ ...agentsQuery(workspace.id), refetchInterval: 5000 }).data;
  const { data, dataUpdatedAt } = query;
  /** Those that work on an issue and those that could, by their ID. */
  const agents = useMemo<ReadonlyMap<string, NamedAgent>>(
    () =>
      new Map(
        [...(data?.agents ?? []), ...(usable ?? []).filter(({ canUse }) => canUse)].map((agent) => [
          agent.id,
          agent,
        ]),
      ),
    [data, usable],
  );
  const { me: userId, today } = lookerAt(me, workspace, dataUpdatedAt);
  const looker = useMemo<Looker>(() => ({ me: userId, today }), [userId, today]);
  const names = useMemo(
    () => namesIn(data?.issues ?? [], members, [...agents.values()], labels, projects),
    [data, members, agents, labels, projects],
  );
  const ties = useMemo(() => tiesIn(data?.issues ?? []), [data]);
  const groups = useMemo(
    () =>
      data && isThere
        ? arrange(data.issues, arrangementOf(address), looker, names, projects)
        : undefined,
    [data, isThere, address, looker, names, projects],
  );
  /** Opens an issue with the way back to this list, if it stands in it. */
  const pathOf = (issue: IssueSummary) =>
    issuePath(
      workspace.id,
      issue.number,
      matchesAll(issue, arrangementOf(address).filters, looker) ? address : undefined,
    );
  return {
    ...opened,
    query,
    groups,
    members,
    agents,
    labels,
    projects,
    names,
    ties,
    pathOf,
    /** What an issue begins with that is added here, or in one of the groups. */
    startIn: (group?: string) =>
      startIn(
        arrangementOf(address).filters,
        me.user.id,
        members,
        group === undefined ? undefined : { group: address.group, key: group },
      ),
  };
}
export type ShownIssues = ReturnType<typeof useIssueList>;
