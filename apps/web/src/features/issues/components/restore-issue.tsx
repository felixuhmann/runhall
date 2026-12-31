import { issueKey } from "@company/shared";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { useRestoreIssue } from "@/features/issues/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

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
  const restore = useRestoreIssue(workspace.id, number);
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
