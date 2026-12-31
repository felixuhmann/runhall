import type { TrashedRoutine } from "@company/shared";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { useRestore } from "@/features/routines/api/routines";
import { explain } from "@/lib/messages";

/** Brings a routine back from Trash with its history. It does not run before someone resumes it. */
export function RestoreRoutine({
  routine: { id, name },
  isSmall = false,
}: {
  routine: Pick<TrashedRoutine, "id" | "name">;
  isSmall?: boolean;
}) {
  const restore = useRestore(id);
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
          success: `${name} is back. It does not run until someone resumes it.`,
          error: explain,
        });
      }}
    >
      Restore
    </PendingButton>
  );
}
