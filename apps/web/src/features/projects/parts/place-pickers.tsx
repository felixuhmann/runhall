import { NO_MILESTONE, NO_PROJECT } from "@company/shared";
import type { Assignment, ProjectChoice } from "@company/shared";
import { Box, Milestone } from "lucide-react";
import { useState } from "react";
import type { Option, PickerProps } from "@/components/common/picker";
import { Picker } from "@/components/common/picker";
import { assignmentTo } from "@/features/issues/model/issues";

export const projectOptions = (projects: Array<ProjectChoice>): Array<Option<string | null>> => [
  { value: null, label: NO_PROJECT, icon: <Box aria-hidden /> },
  ...projects.map(({ id, name }) => ({ value: id, label: name, icon: <Box aria-hidden /> })),
];

interface PlaceProps extends PickerProps<Assignment> {
  projects: Array<ProjectChoice>;
}

/** Both know the whole place as it was when the menu opened, because it changes as one. */
function usePlace({ value, onChange, onOpen, isPlain = false }: PlaceProps) {
  const [seen, setSeen] = useState(value);
  return {
    seen,
    choose: (next: Assignment) => {
      onChange(next, seen);
    },
    menu: {
      isPlain,
      onOpen: () => {
        setSeen(value);
        onOpen?.();
      },
    },
  };
}

export function ProjectPicker(props: PlaceProps) {
  const { choose, menu } = usePlace(props);
  return (
    <Picker
      {...menu}
      label="Project"
      options={projectOptions(props.projects)}
      value={props.value?.projectId ?? null}
      onChange={(id) => {
        choose(assignmentTo(id));
      }}
    />
  );
}

export function MilestonePicker(props: PlaceProps) {
  const { value, projects } = props;
  const { seen, choose, menu } = usePlace(props);
  const milestones = projects.find(({ id }) => id === value?.projectId)?.milestones ?? [];
  return (
    <Picker
      {...menu}
      label="Milestone"
      options={[
        { value: null, label: NO_MILESTONE, icon: <Milestone aria-hidden /> },
        ...milestones.map(({ id, name }) => ({
          value: id,
          label: name,
          icon: <Milestone aria-hidden />,
        })),
      ]}
      value={value?.milestoneId ?? null}
      onChange={(milestoneId) => {
        choose(seen && { ...seen, milestoneId });
      }}
    />
  );
}
