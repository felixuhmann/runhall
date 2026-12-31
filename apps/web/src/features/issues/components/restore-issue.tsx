import { endpoints, issueKey } from "@company/shared";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";

/** Brings an issue back from Trash. */
export function RestoreIssue({
  number,
  isSmall = false,
  onRestored,
}: {
  number: number;
  isSmall?: boolean;
  onRestored?: () => void;
}) {
  const { workspace } = useShell();
  const key = issueKey(workspace.issuePrefix, number);
  const restore = useChange(workspace.id, () =>
    call(endpoints.restoreIssue, { workspaceId: workspace.id, number: String(number) }, null),
  );
  return (
    <PendingButton
      icon={Undo2}
      variant={isSmall ? "outline" : "default"}
      size={isSmall ? "sm" : "default"}
      aria-label={`Restore ${key}`}
      pending={restore.isPending}
      onClick={() => {
        // Not `mutate`, whose callbacks end with this button.
        toast.promise(restore.mutateAsync().then(onRestored), {
          success: `${key} is back in the lists.`,
          error: explain,
        });
      }}
    >
      Restore
    </PendingButton>
  );
}
