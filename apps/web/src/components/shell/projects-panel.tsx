import type { Me, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { CircleUserRound, Goal, Layers, Trash2, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link, useLocation } from "react-router";
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import {
  objectivesPath,
  projectViewName,
  projectsIn,
  projectsPath,
  useProjectAddress,
} from "@/lib/projects";
import { objectivesQuery, projectsQuery } from "@/lib/queries";

const views = [
  { view: "all", icon: Layers },
  { view: "mine", icon: CircleUserRound },
  { view: "at-risk", icon: TriangleAlert },
] as const;

export function ProjectsPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const { data } = useQuery(projectsQuery(workspace.id));
  const { data: objectives } = useQuery(objectivesQuery(workspace.id));
  const [{ view: shown }] = useProjectAddress();
  const objectivesAt = objectivesPath(workspace.id);
  const isInObjectives = useLocation().pathname.startsWith(objectivesAt);
  const toView = (view: typeof shown) => ({
    label: projectViewName[view],
    to: projectsPath(workspace.id, { view }),
    isActive: !isInObjectives && view === shown,
  });
  return (
    <>
      <SidebarContent>
        <SidebarGroup className="py-1">
          <SidebarMenu>
            {views.map(({ view, icon }) => (
              <PanelItem
                key={view}
                {...toView(view)}
                icon={icon}
                count={data && projectsIn(view, data, me.user.id).length}
              />
            ))}
            <PanelItem
              label="Objectives"
              to={objectivesAt}
              icon={Goal}
              isActive={isInObjectives}
              count={objectives?.length}
            />
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <PanelItem {...toView("trash")} icon={Trash2} />
        </SidebarMenu>
      </SidebarFooter>
    </>
  );
}

function PanelItem({
  label,
  to,
  icon: Icon,
  isActive,
  count,
}: {
  label: string;
  to: string;
  icon: LucideIcon;
  isActive: boolean;
  count?: number | undefined;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        render={<Link to={to} aria-current={isActive ? "page" : undefined} />}
      >
        <Icon aria-hidden />
        <span>{label}</span>
      </SidebarMenuButton>
      {count === undefined ? null : <SidebarMenuBadge>{count}</SidebarMenuBadge>}
    </SidebarMenuItem>
  );
}
