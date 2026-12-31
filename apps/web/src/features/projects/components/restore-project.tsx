import { endpoints } from "@company/shared";
import type { ProjectRef } from "@company/shared";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";

/** Brings a project back from Trash with its issues in it, or an objective with its projects. */
export function RestoreProject({
  project: { id, kind, name },
  isSmall = false,
}: {
  project: ProjectRef;
  isSmall?: boolean;
}) {
  const { workspace } = useShell();
  const restore = useChange(workspace.id, async () => {
    await (kind === "project"
      ? call(endpoints.restoreProject, { workspaceId: workspace.id, projectId: id }, null)
      : call(endpoints.restoreObjective, { workspaceId: workspace.id, objectiveId: id }, null));
  });
  return (
    <PendingButton
      icon={Undo2}
      variant={isSmall ? "outline" : "default"}
      size={isSmall ? "sm" : "default"}
      aria-label={`Restore ${name}`}
      pending={restore.isPending}
      onClick={() => {
        // Not `mutate`, whose callbacks end with this button.
        toast.promise(restore.mutateAsync(), {
          success: `${name} is back in the ${kind}s.`,
          error: explain,
        });
      }}
    >
      Restore
    </PendingButton>
  );
}
