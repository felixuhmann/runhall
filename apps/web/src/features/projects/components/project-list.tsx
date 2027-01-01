import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Loaded } from "@/components/common/feedback";
import { ListBody } from "@/components/common/list-body";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import { projectsQuery } from "@/features/projects/api/queries";
import { NewProjectDialog } from "@/features/projects/components/new-project-dialog";
import { NoProjects } from "@/features/projects/components/no-projects";
import { ProjectTable } from "@/features/projects/components/project-table";
import { ChosenStatus, StatusFilter } from "@/features/projects/components/status-filter";
import { useProjectAddress } from "@/features/projects/hooks/use-project-address";
import { projectViewName, projectsPath } from "@/features/projects/model/address";
import type { ProjectView } from "@/features/projects/model/address";
import { projectsIn } from "@/features/projects/model/progress";
import { useShell } from "@/hooks/use-shell";

/** The projects of a view. */
export function ProjectList({ view }: { view: Exclude<ProjectView, "trash"> }) {
  const { me, workspace } = useShell();
  const [{ status }, setAddress] = useProjectAddress();
  const [isAdding, setIsAdding] = useState(false);
  const add = () => {
    setIsAdding(true);
  };
  const filter = (next: typeof status) => void setAddress({ status: next });
  const clear = () => {
    filter([]);
  };
  return (
    <Screen
      isFilled
      title={view === "all" ? "Projects" : projectViewName[view]}
      trail={view === "all" ? [] : [{ label: "Projects", to: projectsPath(workspace.id) }]}
      actions={
        <>
          <StatusFilter status={status} onFilter={filter} />
          <Button size="sm" onClick={add}>
            <Plus aria-hidden data-icon="inline-start" />
            New project
          </Button>
        </>
      }
      tools={status.length > 0 ? <ChosenStatus status={status} onClear={clear} /> : null}
    >
      <Loaded query={useQuery(projectsQuery(workspace.id))}>
        {(projects) => {
          const all = projectsIn(view, projects, me.user.id);
          const shown =
            status.length > 0 ? all.filter((project) => status.includes(project.status)) : all;
          return shown.length > 0 ? (
            <ListBody>
              <ProjectTable kind="project" rows={shown} />
            </ListBody>
          ) : (
            <NoProjects view={view} isFiltered={all.length > 0} onClear={clear} onAdd={add} />
          );
        }}
      </Loaded>
      {isAdding ? (
        <NewProjectDialog
          kind="project"
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </Screen>
  );
}
