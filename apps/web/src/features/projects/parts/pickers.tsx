import { leadName, noLead } from "@company/shared";
import type { ProjectKind, ProjectStatus } from "@company/shared";
import type { ComponentProps } from "react";
import { Picker } from "@/components/common/picker";
import type { PickerProps } from "@/components/common/picker";
import { PersonPicker } from "@/features/people/parts/person-picker";
import { projectStatusOptions } from "@/features/projects/parts/project-status";

export const ProjectStatusPicker = ({
  kind,
  ...props
}: PickerProps<ProjectStatus> & { kind: ProjectKind }) => (
  <Picker label="Status" options={projectStatusOptions(kind)} {...props} />
);

export const LeadPicker = ({
  kind,
  ...props
}: Omit<ComponentProps<typeof PersonPicker>, "label" | "nobody"> & { kind: ProjectKind }) => (
  <PersonPicker label={leadName[kind]} nobody={noLead[kind]} {...props} />
);
