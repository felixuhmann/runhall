import { projectStatusName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Box, CircleCheck, Goal, Layers, ListFilter, Plus, X } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { TrashList } from "@/components/common/trash";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TableCell } from "@/components/ui/table";
import {
  objectivesQuery,
  projectsQuery,
  trashedProjectsQuery,
} from "@/features/projects/api/queries";
import { NewProjectDialog } from "@/features/projects/components/new-project-dialog";
import { ProjectTable } from "@/features/projects/components/project-table";
import { RestoreProject } from "@/features/projects/components/restore-project";
import { useProjectAddress } from "@/features/projects/hooks/use-project-address";
import { projectViewName, projectsPath } from "@/features/projects/model/address";
import type { ProjectView } from "@/features/projects/model/address";
import { projectsIn } from "@/features/projects/model/progress";
import { projectStatusOptions } from "@/features/projects/parts/project-status";
import { useShell } from "@/hooks/use-shell";

export function ProjectsScreen() {
  const [{ view }] = useProjectAddress();
  return view === "trash" ? <ProjectTrash /> : <ProjectList view={view} />;
}

const nothing = {
  mine: {
    icon: Box,
    title: "You lead no project",
    body: "Projects with you as their lead show up here.",
  },
  "at-risk": {
    icon: CircleCheck,
    title: "No projects at risk",
    body: "Open projects show up here when their latest update says At risk or Off track.",
  },
};

function ProjectList({ view }: { view: Exclude<ProjectView, "trash"> }) {
  const { me, workspace } = useShell();
  const [{ status }, setAddress] = useProjectAddress();
  const [isAdding, setIsAdding] = useState(false);
  const add = () => {
    setIsAdding(true);
  };
  const clear = () => void setAddress({ status: [] });
  return (
    <Screen
      isFilled
      title={view === "all" ? "Projects" : projectViewName[view]}
      trail={view === "all" ? [] : [{ label: "Projects", to: projectsPath(workspace.id) }]}
      actions={
        <>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
              <ListFilter aria-hidden data-icon="inline-start" />
              <span className="max-sm:sr-only">Filter</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {projectStatusOptions("project").map(({ value, label, icon }) => (
                <DropdownMenuCheckboxItem
                  key={value}
                  checked={status.includes(value)}
                  onCheckedChange={(isOn) => {
                    void setAddress({
                      status: isOn ? [...status, value] : status.filter((each) => each !== value),
                    });
                  }}
                >
                  {icon}
                  {label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" onClick={add}>
            <Plus aria-hidden data-icon="inline-start" />
            New project
          </Button>
        </>
      }
      tools={
        status.length > 0 ? (
          <div role="group" aria-label="Filters" className="flex flex-wrap gap-2 px-4 pb-3">
            <Badge variant="secondary" className="max-w-full">
              <span className="truncate">
                Status: {status.map((each) => projectStatusName.project[each]).join(", ")}
              </span>
            </Badge>
            <Button variant="ghost" size="xs" onClick={clear}>
              <X aria-hidden data-icon="inline-start" />
              Clear filters
            </Button>
          </div>
        ) : null
      }
    >
      <Loaded query={useQuery(projectsQuery(workspace.id))}>
        {(projects) => {
          const all = projectsIn(view, projects, me.user.id);
          const shown =
            status.length > 0 ? all.filter((project) => status.includes(project.status)) : all;
          if (shown.length > 0) {
            return (
              <Rows>
                <ProjectTable kind="project" rows={shown} />
              </Rows>
            );
          }
          if (all.length > 0) {
            return (
              <EmptyState
                icon={ListFilter}
                title="No projects match these filters"
                body="Other projects in this list are hidden by them."
              >
                <Button variant="outline" onClick={clear}>
                  <X aria-hidden data-icon="inline-start" />
                  Clear filters
                </Button>
              </EmptyState>
            );
          }
          return view !== "all" ? (
            <EmptyState {...nothing[view]}>
              <LinkButton icon={Layers} variant="outline" to={projectsPath(workspace.id)}>
                All projects
              </LinkButton>
            </EmptyState>
          ) : (
            <EmptyState
              icon={Box}
              title="No projects yet"
              body="A project holds the issues, milestones and pages of one piece of work."
            >
              <Button onClick={add}>
                <Plus aria-hidden data-icon="inline-start" />
                New project
              </Button>
            </EmptyState>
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

export function ObjectivesScreen() {
  const { workspace } = useShell();
  const [isAdding, setIsAdding] = useState(false);
  const newObjective = (
    <Button
      size="sm"
      onClick={() => {
        setIsAdding(true);
      }}
    >
      <Plus aria-hidden data-icon="inline-start" />
      New objective
    </Button>
  );
  return (
    <Screen isFilled title="Objectives" actions={newObjective}>
      <Loaded query={useQuery(objectivesQuery(workspace.id))}>
        {(objectives) =>
          objectives.length > 0 ? (
            <Rows>
              <ProjectTable kind="objective" rows={objectives} />
            </Rows>
          ) : (
            <EmptyState
              icon={Goal}
              title="No objectives yet"
              body="An objective says what several projects are for."
            >
              {newObjective}
            </EmptyState>
          )
        }
      </Loaded>
      {isAdding ? (
        <NewProjectDialog
          kind="objective"
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </Screen>
  );
}

const Rows = ({ children }: { children: ReactNode }) => (
  <div className="h-full overflow-y-auto border-t px-4 pb-16">{children}</div>
);

function ProjectTrash() {
  const { workspace } = useShell();
  return (
    <Screen
      title={projectViewName.trash}
      trail={[{ label: "Projects", to: projectsPath(workspace.id) }]}
    >
      <TrashList
        query={useQuery(trashedProjectsQuery(workspace.id))}
        what="Projects and objectives"
        stays="Their issues and pages stay."
        columns={["Name", "Kind"]}
        cells={({ name, kind }) => (
          <>
            <TableCell className="max-w-32 truncate sm:max-w-96">{name}</TableCell>
            <TableCell>{kind === "project" ? "Project" : "Objective"}</TableCell>
          </>
        )}
        actions={(project) => <RestoreProject project={project} isSmall />}
      />
    </Screen>
  );
}
