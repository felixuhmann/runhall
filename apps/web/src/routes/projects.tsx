import { NO_LEAD, TRASH_DAYS, projectStatusName } from "@company/shared";
import type { ProjectSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Box, Layers, ListFilter, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { LinkButton } from "@/components/buttons";
import { EmptyState, Loaded } from "@/components/feedback";
import { AssigneeIcon } from "@/components/issues/icons";
import { NewProjectDialog } from "@/components/projects/new-project-dialog";
import { ProjectProgress } from "@/components/projects/project-progress";
import { ProjectStatusIcon, projectStatusOptions } from "@/components/projects/project-status";
import { RestoreProject } from "@/components/projects/restore-project";
import { Screen } from "@/components/screen";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useShell } from "@/hooks/use-shell";
import { formatDay } from "@/lib/issues";
import {
  countOf,
  percentOf,
  projectPath,
  projectViewName,
  projectsIn,
  projectsPath,
  useProjectAddress,
} from "@/lib/projects";
import { projectsQuery, trashedProjectsQuery } from "@/lib/queries";

export function ProjectsScreen() {
  const [{ view }] = useProjectAddress();
  return view === "trash" ? <ProjectTrash /> : <ProjectList view={view} />;
}

function ProjectList({ view }: { view: "all" | "mine" }) {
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
      workspace={workspace.name}
      trail={view === "all" ? [] : [{ label: "Projects", to: projectsPath(workspace.id) }]}
      actions={
        <>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
              <ListFilter aria-hidden data-icon="inline-start" />
              <span className="max-sm:sr-only">Filter</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {projectStatusOptions.map(({ value, label, icon }) => (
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
                Status: {status.map((each) => projectStatusName[each]).join(", ")}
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
            return <ProjectTable projects={shown} />;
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
          return view === "mine" ? (
            <EmptyState
              icon={Box}
              title="You lead no project"
              body="Projects with you as their lead show up here."
            >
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
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </Screen>
  );
}

const countIssues = (count: number) => `${count} ${count === 1 ? "issue" : "issues"}`;

/** Where there is little room, the lead, the day and the number of issues stand below the name. */
function ProjectTable({ projects }: { projects: Array<ProjectSummary> }) {
  return (
    <div className="@container h-full overflow-y-auto border-t px-4 pb-16">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-full">Name</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="hidden @2xl:table-cell">Lead</TableHead>
            <TableHead>Progress</TableHead>
            <TableHead className="hidden @2xl:table-cell">Target</TableHead>
            <TableHead className="hidden text-right @2xl:table-cell">Issues</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {projects.map((project) => (
            <ProjectRow key={project.id} project={project} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ProjectRow({ project }: { project: ProjectSummary }) {
  const { workspace } = useShell();
  const { id, name, summary, status, lead, progress, milestones, targetOn, issueCount } = project;
  const below = [
    lead?.name ?? NO_LEAD,
    ...(targetOn ? [formatDay(targetOn)] : []),
    countIssues(issueCount),
  ];
  return (
    <TableRow>
      <TableCell className="w-full max-w-0">
        <Link
          to={projectPath(workspace.id, id)}
          title={name}
          className="flex min-w-0 items-center gap-3 rounded-md py-1 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Box aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium">{name}</span>
        </Link>
        {summary ? (
          <p title={summary} className="truncate pl-7 text-xs text-muted-foreground">
            {summary}
          </p>
        ) : null}
        <p className="pl-7 text-xs whitespace-normal text-muted-foreground @2xl:hidden">
          {below.join(" · ")}
        </p>
      </TableCell>
      <TableCell>
        <span title={projectStatusName[status]} className="flex items-center gap-2">
          <ProjectStatusIcon status={status} />
          <span className="max-sm:sr-only">{projectStatusName[status]}</span>
        </span>
      </TableCell>
      <TableCell className="hidden @2xl:table-cell">
        <span className="flex items-center gap-2">
          <AssigneeIcon name={lead?.name} />
          <span title={lead?.name} className="max-w-32 truncate">
            {lead?.name ?? NO_LEAD}
          </span>
        </span>
      </TableCell>
      <TableCell>
        <span className="flex items-center gap-2">
          <span className="w-16 sm:w-24">
            <ProjectProgress label={`Progress of ${name}`} progress={progress} />
          </span>
          <span className="w-10 text-right text-muted-foreground tabular-nums">
            {percentOf(progress)} %
          </span>
        </span>
        {milestones.of > 0 ? (
          <p className="text-xs text-muted-foreground tabular-nums">
            {countOf(milestones, "milestone")}
          </p>
        ) : null}
      </TableCell>
      <TableCell className="hidden @2xl:table-cell">
        {targetOn ? formatDay(targetOn) : "–"}
      </TableCell>
      <TableCell className="hidden text-right @2xl:table-cell">
        <span className="text-muted-foreground tabular-nums">{issueCount}</span>
      </TableCell>
    </TableRow>
  );
}

const lifetime = `Projects are deleted for good ${TRASH_DAYS} days after they were moved here. Their issues and pages stay.`;

function ProjectTrash() {
  const { workspace } = useShell();
  return (
    <Screen
      title={projectViewName.trash}
      workspace={workspace.name}
      trail={[{ label: "Projects", to: projectsPath(workspace.id) }]}
    >
      <Loaded query={useQuery(trashedProjectsQuery(workspace.id))}>
        {(projects) =>
          projects.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">{lifetime}</p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Project</TableHead>
                    <TableHead>Time left</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {projects.map((project) => (
                    <TableRow key={project.id}>
                      <TableCell className="max-w-32 truncate sm:max-w-96">
                        {project.name}
                      </TableCell>
                      <TableCell>
                        {project.daysLeft === 1 ? "1 day" : `${project.daysLeft} days`} left
                      </TableCell>
                      <TableCell className="text-right">
                        <RestoreProject project={project} isSmall />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          ) : (
            <EmptyState icon={Trash2} title="Trash is empty" body={lifetime} />
          )
        }
      </Loaded>
    </Screen>
  );
}
