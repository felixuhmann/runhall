import { useQuery } from "@tanstack/react-query";
import { Screen } from "@/components/common/screen";
import { TrashList } from "@/components/common/trash";
import { TableCell } from "@/components/ui/table";
import { trashedProjectsQuery } from "@/features/projects/api/queries";
import { ProjectList } from "@/features/projects/components/project-list";
import { RestoreProject } from "@/features/projects/components/restore-project";
import { useProjectAddress } from "@/features/projects/hooks/use-project-address";
import { projectViewName, projectsPath } from "@/features/projects/model/address";
import { useShell } from "@/hooks/use-shell";

export function ProjectsScreen() {
  const [{ view }] = useProjectAddress();
  return view === "trash" ? <ProjectTrash /> : <ProjectList view={view} />;
}

function ProjectTrash() {
  const { workspace } = useShell();
  return (
    <Screen
      title={projectViewName.trash}
      trail={[{ label: "Projects", to: projectsPath(workspace.id) }]}
    >
      <TrashList
        query={useQuery(trashedProjectsQuery(workspace.id))}
        what="Projects and objectives"
        stays="Their issues and pages stay."
        columns={["Name", "Kind"]}
        cells={({ name, kind }) => (
          <>
            <TableCell className="max-w-32 truncate sm:max-w-96">{name}</TableCell>
            <TableCell>{kind === "project" ? "Project" : "Objective"}</TableCell>
          </>
        )}
        actions={(project) => <RestoreProject project={project} isSmall />}
      />
    </Screen>
  );
}
