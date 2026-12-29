import { endpoints } from "@company/shared";
import type { Project } from "@company/shared";
import { WorkLinks } from "@/components/work-links";
import { useProjectEdit } from "@/hooks/use-project-edit";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";

export function ProjectLinks({ project }: { project: Project }) {
  const { workspace } = useShell();
  const { id: projectId, name, links, home } = project;
  return (
    <WorkLinks
      name={name}
      links={links}
      otherPages={home ? [home.id] : []}
      edit={useProjectEdit(project)}
      unlink={(id) =>
        call(
          endpoints.changeProject,
          { workspaceId: workspace.id, projectId },
          { property: "unlink", id },
        )
      }
    />
  );
}
