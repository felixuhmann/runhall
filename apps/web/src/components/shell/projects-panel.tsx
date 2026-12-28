import type { Me, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { CircleUserRound, Layers, Trash2 } from "lucide-react";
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
import { projectViewName, projectsIn, projectsPath, useProjectAddress } from "@/lib/projects";
import type { ProjectView } from "@/lib/projects";
import { projectsQuery } from "@/lib/queries";

const views = [
  { view: "all", icon: Layers },
  { view: "mine", icon: CircleUserRound },
] as const;

export function ProjectsPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const { data } = useQuery(projectsQuery(workspace.id));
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
                count={data && projectsIn(view, data, me.user.id).length}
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

function ViewItem({
  view,
  icon: Icon,
  workspaceId,
  count,
}: {
  view: ProjectView;
  icon: LucideIcon;
  workspaceId: string;
  count?: number | undefined;
}) {
  const [{ view: open }] = useProjectAddress();
  const isActive = open === view;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        render={
          <Link
            to={projectsPath(workspaceId, { view })}
            aria-current={isActive ? "page" : undefined}
          />
        }
      >
        <Icon aria-hidden />
        <span>{projectViewName[view]}</span>
      </SidebarMenuButton>
      {count === undefined ? null : <SidebarMenuBadge>{count}</SidebarMenuBadge>}
    </SidebarMenuItem>
  );
}
