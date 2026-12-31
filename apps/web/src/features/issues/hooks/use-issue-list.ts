import { arrange, byId, matchesAll, namesIn } from "@company/shared";
import type {
  CustomerName,
  DealChoice,
  IssueSummary,
  Label,
  Looker,
  Member,
  NamedAgent,
  ProjectChoice,
} from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { agentsQuery } from "@/features/agents/api/queries";
import { issuesQuery } from "@/features/issues/api/queries";
import { issuePath } from "@/features/issues/model/address";
import { arrangementOf } from "@/features/issues/model/arrangement";
import { tiesIn } from "@/features/issues/model/relations";
import { lookerAt } from "@/features/people/model/looker";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";
import { useIssueAddress } from "./use-issue-address.ts";

const noMembers: Array<Member> = [];
const noLabels: Array<Label> = [];
const noProjects: Array<ProjectChoice> = [];
const noDeals: Array<DealChoice> = [];
const noCompanies: Array<CustomerName> = [];

/** The list that the address names, for its own screen and for an issue that was opened from it. */
export function useIssueList() {
  const { me, workspace } = useShell();
  const query = useQuery(issuesQuery(workspace.id));
  const opened = useIssueAddress(query.data?.views);
  const { address, isThere } = opened;
  const members = useQuery(peopleQuery(workspace.id)).data?.members ?? noMembers;
  const labels = query.data?.labels ?? noLabels;
  const projects = query.data?.projects ?? noProjects;
  const deals = query.data?.deals ?? noDeals;
  const companies = query.data?.companies ?? noCompanies;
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
  const looker = useMemo<Looker>(
    () => ({
      me: userId,
      today,
      projects: byId(projects),
      deals: byId(deals),
    }),
    [userId, today, projects, deals],
  );
  const names = useMemo(
    () =>
      namesIn(
        data?.issues ?? [],
        members,
        [...agents.values()],
        [...labels, ...projects, ...deals, ...companies],
      ),
    [data, members, agents, labels, projects, deals, companies],
  );
  const ties = useMemo(() => tiesIn(data?.issues ?? []), [data]);
  const groups = useMemo(
    () =>
      data && isThere ? arrange(data.issues, arrangementOf(address), looker, names) : undefined,
    [data, isThere, address, looker, names],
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
    deals,
    companies,
    looker,
    names,
    ties,
    pathOf,
  };
}
export type ShownIssues = ReturnType<typeof useIssueList>;
