import { projectStatus, projectStatusName } from "@company/shared";
import type { IssueStatus, ProjectStatus } from "@company/shared";
import { StatusIcon } from "@/components/issues/icons";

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

export const projectStatusOptions = projectStatus.options.map((status) => ({
  value: status,
  label: projectStatusName[status],
  icon: <ProjectStatusIcon status={status} />,
}));
