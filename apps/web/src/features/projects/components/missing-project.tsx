import type { ProjectKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { InTrash } from "@/components/common/trash";
import { trashedProjectsQuery } from "@/features/projects/api/queries";
import { RestoreProject } from "@/features/projects/components/restore-project";
import type { Target } from "@/features/projects/model/address";
import { useShell } from "@/hooks/use-shell";

const inTrash: Record<ProjectKind, string> = {
  project: "Its issues and pages are still where they were.",
  objective: "Its projects and its home page are still where they were.",
};

/** Stands in the place of a project or an objective that nobody can open. */
export function MissingProject({ kind, id }: Target) {
  const { workspace } = useShell();
  return (
    <InTrash
      query={useQuery(trashedProjectsQuery(workspace.id))}
      isIt={(each) => each.id === id && each.kind === kind}
    >
      {(project) => ({
        name: project.name,
        body: inTrash[kind],
        restore: <RestoreProject project={project} />,
      })}
    </InTrash>
  );
}
