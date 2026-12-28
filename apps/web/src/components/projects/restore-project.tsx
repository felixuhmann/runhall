import { endpoints } from "@company/shared";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/buttons";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { explain } from "@/lib/messages";
import { useChange } from "@/lib/queries";

/** Brings a project back from Trash, and its issues back into it. */
export function RestoreProject({
  project: { id: projectId, name },
  isSmall = false,
}: {
  project: { id: string; name: string };
  isSmall?: boolean;
}) {
  const { workspace } = useShell();
  const restore = useChange(workspace.id, () =>
    call(endpoints.restoreProject, { workspaceId: workspace.id, projectId }, null),
  );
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
          success: `${name} is back in the projects.`,
          error: explain,
        });
      }}
    >
      Restore
    </PendingButton>
  );
}
