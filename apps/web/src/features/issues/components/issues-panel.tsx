import { VIEW_FILTER, byId, matchesAll } from "@company/shared";
import type { IssueFilter, IssueView, Me, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { CircleDashed, CircleUserRound, Layers, Trash2, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useMemo } from "react";
import { NavItem, PanelGroup } from "@/components/common/panel-nav";
import { SidebarContent, SidebarFooter, SidebarMenu } from "@/components/ui/sidebar";
import { issuesQuery } from "@/features/issues/api/queries";
import { useIssueAddress } from "@/features/issues/hooks/use-issue-address";
import { isWithinScope, issuesPath } from "@/features/issues/model/address";
import type { IssueAddress } from "@/features/issues/model/address";
import { arrangementOf } from "@/features/issues/model/arrangement";
import { viewName } from "@/features/issues/model/wording";
import { lookerAt } from "@/features/people/model/looker";
import { ViewsGroup } from "@/features/views/parts/views-group";

const views: Array<{ view: IssueView; icon: LucideIcon }> = [
  { view: "mine", icon: CircleUserRound },
  { view: "active", icon: Zap },
  { view: "backlog", icon: CircleDashed },
  { view: "all", icon: Layers },
];

export function IssuesPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const { data, dataUpdatedAt } = useQuery(issuesQuery(workspace.id));
  const { address, isThere, keep } = useIssueAddress(data?.views);
  const { me: userId, today } = lookerAt(me, workspace, dataUpdatedAt);
  const counts = useMemo(() => {
    const looker = {
      me: userId,
      today,
      projects: byId(data?.projects ?? []),
      deals: byId(data?.deals ?? []),
    };
    const countIn = (filters: Array<IssueFilter>) =>
      data?.issues.filter((issue) => matchesAll(issue, filters, looker)).length;
    return new Map([
      ...views.map(({ view }) => [view, countIn([VIEW_FILTER[view]])] as const),
      ...(data?.views ?? []).map(
        ({ id, settings }) => [id, countIn(arrangementOf(settings).filters)] as const,
      ),
    ]);
  }, [data, userId, today]);
  const { group, order, layout, saved } = address;
  /** Another view keeps how issues are shown and lets go of the filters. */
  const link = (view: IssueAddress["view"]) => ({
    label: viewName[view],
    to: issuesPath(workspace.id, { view, group, order, layout }),
    isActive: address.view === view && saved === null && !isWithinScope(address),
  });
  return (
    <>
      <SidebarContent>
        <PanelGroup>
          {views.map(({ view, icon: Icon }) => (
            <NavItem
              key={view}
              {...link(view)}
              icon={<Icon aria-hidden />}
              count={counts.get(view)}
            />
          ))}
        </PanelGroup>
        <ViewsGroup
          title="Views"
          views={data?.views ?? []}
          open={saved}
          pathOf={(id) => issuesPath(workspace.id, { saved: id })}
          countOf={(id) => counts.get(id)}
          keep={isThere && !isWithinScope(address) && address.view !== "trash" ? keep : null}
        />
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <NavItem {...link("trash")} icon={<Trash2 aria-hidden />} />
        </SidebarMenu>
      </SidebarFooter>
    </>
  );
}
