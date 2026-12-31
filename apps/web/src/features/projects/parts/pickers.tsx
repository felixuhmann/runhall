import { leadName, noLead } from "@company/shared";
import type { ProjectKind, ProjectStatus } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Picker } from "@/components/common/picker";
import type { PickerProps } from "@/components/common/picker";
import { assigneeOptions } from "@/features/people/parts/person-picker";
import { projectStatusOptions } from "@/features/projects/parts/project-status";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";

export const ProjectStatusPicker = ({
  kind,
  ...props
}: PickerProps<ProjectStatus> & { kind: ProjectKind }) => (
  <Picker label="Status" options={projectStatusOptions(kind)} {...props} />
);

export function LeadPicker({
  kind,
  former,
  ...props
}: PickerProps<string | null> & {
  kind: ProjectKind;
  former?: { userId: string; name: string } | null;
}) {
  const { workspace } = useShell();
  const { data } = useQuery(peopleQuery(workspace.id));
  return (
    <Picker
      label={leadName[kind]}
      options={assigneeOptions(data?.members ?? [], { former, nobody: noLead[kind] })}
      {...props}
    />
  );
}
