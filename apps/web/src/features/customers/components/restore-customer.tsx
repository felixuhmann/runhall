import { endpoints } from "@company/shared";
import type { SalesRef } from "@company/shared";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { manyCustomers } from "@/features/customers/model/customers";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";

export function RestoreCustomer({
  customer: { id, kind, name },
  isSmall = false,
}: {
  customer: SalesRef;
  isSmall?: boolean;
}) {
  const { workspace } = useShell();
  const restore = useChange(workspace.id, async () => {
    const workspaceId = workspace.id;
    switch (kind) {
      case "company":
        await call(endpoints.restoreCompany, { workspaceId, companyId: id }, null);
        break;
      case "contact":
        await call(endpoints.restoreContact, { workspaceId, contactId: id }, null);
        break;
      case "deal":
        await call(endpoints.restoreDeal, { workspaceId, dealId: id }, null);
    }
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
          success: `${name} is back in the ${manyCustomers[kind]}.`,
          error: explain,
        });
      }}
    >
      Restore
    </PendingButton>
  );
}
