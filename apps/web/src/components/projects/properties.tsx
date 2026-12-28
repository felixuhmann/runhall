import { leadName } from "@company/shared";
import type { Objective, Project } from "@company/shared";
import { Box, Goal } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Link } from "react-router";
import { DayPicker } from "@/components/issues/pickers";
import { LeadPicker, ProjectStatusPicker } from "@/components/projects/pickers";
import { PropertyRow } from "@/components/property-row";
import { useProjectEdit } from "@/hooks/use-project-edit";
import type { ProjectChange } from "@/hooks/use-project-edit";
import { useShell } from "@/hooks/use-shell";
import { projectPath } from "@/lib/projects";

/** Each choice applies at once. */
export function ProjectProperties({ project }: { project: Project | Objective }) {
  const { kind } = project;
  return (
    <section aria-label="Properties" className="grid content-start gap-1">
      <Property
        label="Status"
        project={project}
        value={project.status}
        change={(from, to) => ({ property: "status", from, to })}
      >
        {(props) => <ProjectStatusPicker {...props} kind={kind} />}
      </Property>
      <Property
        label={leadName[kind]}
        project={project}
        value={project.lead?.userId ?? null}
        change={(from, to) => ({ property: "lead", from, to })}
      >
        {(props) => <LeadPicker {...props} kind={kind} former={project.lead} />}
      </Property>
      <Property
        label="Start"
        project={project}
        value={project.startOn}
        change={(from, to) => ({ property: "start", from, to })}
      >
        {(props) => <DayPicker {...props} label="Start" />}
      </Property>
      <Property
        label="Target"
        project={project}
        value={project.targetOn}
        change={(from, to) => ({ property: "target", from, to })}
      >
        {(props) => <DayPicker {...props} label="Target" />}
      </Property>
      {project.kind === "project" ? (
        <Fact label="Objectives">
          <Objectives objectives={project.objectives} />
        </Fact>
      ) : (
        <Fact label="Projects">
          <span className="flex min-h-7 items-center gap-1.5 px-2.5 tabular-nums">
            <Box aria-hidden className="size-4 text-muted-foreground" />
            {project.projects.length}
          </span>
        </Fact>
      )}
    </section>
  );
}

function Property<Value>({
  project,
  ...row
}: Omit<ComponentProps<typeof PropertyRow<Value, ProjectChange>>, "edit"> & {
  project: Project | Objective;
}) {
  return <PropertyRow {...row} edit={useProjectEdit(project)} />;
}

/** What nobody changes here. */
const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 items-start gap-2 text-sm">
    <span className="w-20 shrink-0 leading-7 text-muted-foreground">{label}</span>
    {children}
  </div>
);

function Objectives({ objectives }: Pick<Project, "objectives">) {
  const { workspace } = useShell();
  return objectives.length > 0 ? (
    <ul className="grid min-w-0">
      {objectives.map(({ id, name }) => (
        <li key={id} className="min-w-0">
          <Link
            to={projectPath(workspace.id, { kind: "objective", id })}
            title={name}
            className="flex min-h-7 min-w-0 items-center gap-1.5 rounded-md px-2.5 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Goal aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{name}</span>
          </Link>
        </li>
      ))}
    </ul>
  ) : (
    <span className="px-2.5 leading-7 text-muted-foreground">None</span>
  );
}
