import { projectStatus, projectStatusName } from "@company/shared";
import type { IssueStatus, ProjectKind, ProjectStatus } from "@company/shared";
import { StatusIcon } from "@/features/issues/parts/icons";

/** The same pictures as for issues, so that nobody has to learn others. */
const alike: Record<ProjectStatus, IssueStatus> = {
  backlog: "backlog",
  planned: "todo",
  in_progress: "in_progress",
  completed: "done",
  canceled: "canceled",
};

export const ProjectStatusIcon = ({ status }: { status: ProjectStatus }) => (
  <StatusIcon status={alike[status]} />
);

export const projectStatusOptions = (kind: ProjectKind) =>
  projectStatus.options.map((status) => ({
    value: status,
    label: projectStatusName[kind][status],
    icon: <ProjectStatusIcon status={status} />,
  }));
