import type { Me, Workspace } from "@company/shared";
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
import { groupsIn, issuesPath, useIssueView, viewName } from "@/lib/issues";
import type { View } from "@/lib/issues";
import { issuesQuery } from "@/lib/queries";

const views: Array<{ view: View; icon: LucideIcon }> = [
  { view: "mine", icon: CircleUserRound },
  { view: "active", icon: Zap },
  { view: "backlog", icon: CircleDashed },
  { view: "all", icon: Layers },
];

export function IssuesPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const { data } = useQuery(issuesQuery(workspace.id));
  const countIn = (view: View) =>
    data &&
    groupsIn(view, data.issues, me.user.id).reduce((sum, { issues }) => sum + issues.length, 0);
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

/** Stays marked while an issue is open that someone found in it. */
function ViewItem({
  view,
  icon: Icon,
  workspaceId,
  count,
}: {
  view: View | "trash";
  icon: LucideIcon;
  workspaceId: string;
  count?: number | undefined;
}) {
  const isActive = useIssueView() === view;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        render={
          <Link to={issuesPath(workspaceId, view)} aria-current={isActive ? "page" : undefined} />
        }
      >
        <Icon aria-hidden />
        <span>{viewName[view]}</span>
      </SidebarMenuButton>
      {count === undefined ? null : <SidebarMenuBadge>{count}</SidebarMenuBadge>}
    </SidebarMenuItem>
  );
}
