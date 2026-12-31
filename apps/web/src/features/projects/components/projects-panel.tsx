import type { Me, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { CircleUserRound, Goal, Layers, Trash2, TriangleAlert } from "lucide-react";
import { useLocation } from "react-router";
import { NavItem, PanelGroup } from "@/components/common/panel-nav";
import { SidebarContent, SidebarFooter, SidebarMenu } from "@/components/ui/sidebar";
import { objectivesQuery, projectsQuery } from "@/features/projects/api/queries";
import { useProjectAddress } from "@/features/projects/hooks/use-project-address";
import { objectivesPath, projectViewName, projectsPath } from "@/features/projects/model/address";
import { projectsIn } from "@/features/projects/model/progress";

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
        <PanelGroup>
          {views.map(({ view, icon: Icon }) => (
            <NavItem
              key={view}
              {...toView(view)}
              icon={<Icon aria-hidden />}
              count={data && projectsIn(view, data, me.user.id).length}
            />
          ))}
          <NavItem
            label="Objectives"
            to={objectivesAt}
            icon={<Goal aria-hidden />}
            isActive={isInObjectives}
            count={objectives?.length}
          />
        </PanelGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <NavItem {...toView("trash")} icon={<Trash2 aria-hidden />} />
        </SidebarMenu>
      </SidebarFooter>
    </>
  );
}
