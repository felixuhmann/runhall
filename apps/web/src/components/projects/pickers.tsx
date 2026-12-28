import { NO_LEAD } from "@company/shared";
import type { ProjectStatus } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Picker, assigneeOptions } from "@/components/issues/pickers";
import type { PickerProps } from "@/components/issues/pickers";
import { projectStatusOptions } from "@/components/projects/project-status";
import { useShell } from "@/hooks/use-shell";
import { peopleQuery } from "@/lib/queries";

export const ProjectStatusPicker = (props: PickerProps<ProjectStatus>) => (
  <Picker label="Status" options={projectStatusOptions} {...props} />
);

export function LeadPicker({
  former,
  ...props
}: PickerProps<string | null> & { former?: { userId: string; name: string } | null }) {
  const { workspace } = useShell();
  const { data } = useQuery(peopleQuery(workspace.id));
  return (
    <Picker
      label="Lead"
      options={assigneeOptions(data?.members ?? [], { former, nobody: NO_LEAD })}
      {...props}
    />
  );
}
