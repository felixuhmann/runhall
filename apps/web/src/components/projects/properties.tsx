import type { ChangeProjectInput, Project } from "@company/shared";
import type { ComponentProps } from "react";
import { DayPicker } from "@/components/issues/pickers";
import { LeadPicker, ProjectStatusPicker } from "@/components/projects/pickers";
import { PropertyRow } from "@/components/property-row";
import { useProjectEdit } from "@/hooks/use-project-edit";

/** Each choice applies at once. */
export function ProjectProperties({ project }: { project: Project }) {
  return (
    <section aria-label="Properties" className="grid content-start gap-1">
      <Property
        label="Status"
        project={project}
        value={project.status}
        change={(from, to) => ({ property: "status", from, to })}
      >
        {(props) => <ProjectStatusPicker {...props} />}
      </Property>
      <Property
        label="Lead"
        project={project}
        value={project.lead?.userId ?? null}
        change={(from, to) => ({ property: "lead", from, to })}
      >
        {(props) => <LeadPicker {...props} former={project.lead} />}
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
    </section>
  );
}

function Property<Value>({
  project,
  ...row
}: Omit<ComponentProps<typeof PropertyRow<Value, ChangeProjectInput>>, "edit"> & {
  project: Project;
}) {
  return <PropertyRow {...row} edit={useProjectEdit(project)} />;
}
