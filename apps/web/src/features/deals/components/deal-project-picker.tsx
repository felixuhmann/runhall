import { NO_PROJECT } from "@company/shared";
import type { ProjectName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Box } from "lucide-react";
import { Picker } from "@/components/common/picker";
import type { PickerProps } from "@/components/common/picker";
import { projectsQuery } from "@/features/projects/api/queries";
import { useShell } from "@/hooks/use-shell";

/** The projects that a deal of this company can have: its own ones, and those without a customer. */
export function DealProjectPicker({
  companyId,
  known,
  ...props
}: PickerProps<string | null> & {
  companyId: string;
  /** What it has now, for as long as the list of projects has not loaded. */
  known: ProjectName | null;
}) {
  const { workspace } = useShell();
  const { data = [] } = useQuery(projectsQuery(workspace.id));
  const fitting = [
    ...data.filter(({ company }) => company?.id === companyId),
    ...data.filter(({ company }) => company === null),
  ];
  const projects =
    known && !fitting.some(({ id }) => id === known.id) ? [known, ...fitting] : fitting;
  return (
    <Picker
      label="Project"
      options={[
        { value: null, label: NO_PROJECT, icon: <Box aria-hidden /> },
        ...projects.map(({ id, name }) => ({ value: id, label: name, icon: <Box aria-hidden /> })),
      ]}
      {...props}
    />
  );
}
