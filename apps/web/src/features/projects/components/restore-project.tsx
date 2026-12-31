import type { ProjectRef } from "@company/shared";
import { RestoreButton } from "@/components/common/trash";
import { useRestoreProject } from "@/features/projects/api/mutations";
import { useShell } from "@/hooks/use-shell";

/** Brings a project back from Trash with its issues in it, or an objective with its projects. */
export function RestoreProject({
  project: { id, kind, name },
  isSmall = false,
}: {
  project: ProjectRef;
  isSmall?: boolean;
}) {
  const { workspace } = useShell();
  return (
    <RestoreButton
      name={name}
      success={`${name} is back in the ${kind}s.`}
      restore={useRestoreProject(workspace.id, kind, id)}
      isSmall={isSmall}
    />
  );
}
