import type { Project } from "@company/shared";
import { WorkLinks } from "@/features/pages/parts/work-links";
import { changeProject } from "@/features/projects/api/mutations";
import { useProjectEdit } from "@/features/projects/hooks/use-project-edit";
import { useShell } from "@/hooks/use-shell";

export function ProjectLinks({ project }: { project: Project }) {
  const { workspace } = useShell();
  const { id: projectId, name, links, home } = project;
  return (
    <WorkLinks
      name={name}
      links={links}
      otherPages={home ? [home.id] : []}
      edit={useProjectEdit(project)}
      titleEdit={useProjectEdit(project)}
      unlink={(id) => changeProject(workspace.id, projectId, { property: "unlink", id })}
    />
  );
}
