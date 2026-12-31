import { leadName } from "@company/shared";
import type { Objective, Project } from "@company/shared";
import { Goal } from "lucide-react";
import type { ComponentProps } from "react";
import { Link } from "react-router";
import { DayPicker } from "@/components/common/picker";
import { Fact, PropertyRow } from "@/components/common/property-row";
import { CustomerPicker } from "@/features/customers/parts/company-picker";
import { OpenCompany } from "@/features/customers/parts/open-company";
import { useProjectEdit } from "@/features/projects/hooks/use-project-edit";
import type { ProjectChange } from "@/features/projects/hooks/use-project-edit";
import { projectPath } from "@/features/projects/model/address";
import { LeadPicker, ProjectStatusPicker } from "@/features/projects/parts/pickers";
import { useShell } from "@/hooks/use-shell";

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
      {project.kind === "project" ? (
        <Property
          label="Customer"
          project={project}
          value={project.company?.id ?? null}
          change={(from, to) => ({ property: "customer", from, to })}
        >
          {(props) => (
            <>
              <CustomerPicker {...props} known={project.company} />
              {project.company ? <OpenCompany company={project.company} /> : null}
            </>
          )}
        </Property>
      ) : null}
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
      ) : null}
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
