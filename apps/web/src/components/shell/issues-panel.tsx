import type { IssueView, Me, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { CircleDashed, CircleUserRound, Layers, Trash2, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router";
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { isIn, issuesPath, lookerAt, useIssueAddress, viewName } from "@/lib/issues";
import type { IssueAddress } from "@/lib/issues";
import { issuesQuery } from "@/lib/queries";

const views: Array<{ view: IssueView; icon: LucideIcon }> = [
  { view: "mine", icon: CircleUserRound },
  { view: "active", icon: Zap },
  { view: "backlog", icon: CircleDashed },
  { view: "all", icon: Layers },
];

export function IssuesPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const { data, dataUpdatedAt } = useQuery(issuesQuery(workspace.id));
  const looker = lookerAt(me, workspace, dataUpdatedAt);
  const countIn = (view: IssueView) =>
    data?.issues.filter((issue) => isIn(view, issue, looker)).length;
  return (
    <>
      <SidebarContent>
        <SidebarGroup className="py-1">
          <SidebarMenu>
            {views.map(({ view, icon }) => (
              <ViewItem
                key={view}
                view={view}
                icon={icon}
                workspaceId={workspace.id}
                count={countIn(view)}
              />
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <ViewItem view="trash" icon={Trash2} workspaceId={workspace.id} />
        </SidebarMenu>
      </SidebarFooter>
    </>
  );
}

/**
 * Stays marked while an issue is open that someone found in it. Opening another one keeps how issues
 * are shown and lets go of the filters.
 */
function ViewItem({
  view,
  icon: Icon,
  workspaceId,
  count,
}: {
  view: IssueAddress["view"];
  icon: LucideIcon;
  workspaceId: string;
  count?: number | undefined;
}) {
  const [{ view: open, group, order, layout, fromProject }] = useIssueAddress();
  const isActive = open === view && !fromProject;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        render={
          <Link
            to={issuesPath(workspaceId, { view, group, order, layout })}
            aria-current={isActive ? "page" : undefined}
          />
        }
      >
        <Icon aria-hidden />
        <span>{viewName[view]}</span>
      </SidebarMenuButton>
      {count === undefined ? null : <SidebarMenuBadge>{count}</SidebarMenuBadge>}
    </SidebarMenuItem>
  );
}
