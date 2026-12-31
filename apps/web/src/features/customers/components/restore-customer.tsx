import type { SalesRef } from "@company/shared";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { useRestoreCustomer } from "@/features/customers/api/mutations";
import { manyCustomers } from "@/features/customers/model/customers";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export function RestoreCustomer({
  customer: { id, kind, name },
  isSmall = false,
}: {
  customer: SalesRef;
  isSmall?: boolean;
}) {
  const { workspace } = useShell();
  const restore = useRestoreCustomer(workspace.id, kind, id);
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
          success: `${name} is back in the ${manyCustomers[kind]}.`,
          error: explain,
        });
      }}
    >
      Restore
    </PendingButton>
  );
}
