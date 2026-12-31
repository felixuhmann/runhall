import type { ProjectName } from "@company/shared";
import { OpenLink } from "@/components/common/open-link";
import { projectPath } from "@/features/projects/model/projects";
import { useShell } from "@/hooks/use-shell";

export function OpenProject({ project: { id, name } }: { project: ProjectName }) {
  const { workspace } = useShell();
  return <OpenLink name={name} to={projectPath(workspace.id, { kind: "project", id })} />;
}
