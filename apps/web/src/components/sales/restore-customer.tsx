import { endpoints } from "@company/shared";
import type { CustomerRef } from "@company/shared";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/buttons";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { manyCustomers } from "@/lib/customers";
import { explain } from "@/lib/messages";
import { useChange } from "@/lib/queries";

/** Brings back a contact, or a company with the contacts that went along. */
export function RestoreCustomer({
  customer: { id, kind, name },
  isSmall = false,
}: {
  customer: CustomerRef;
  isSmall?: boolean;
}) {
  const { workspace } = useShell();
  const restore = useChange(workspace.id, async () => {
    await (kind === "company"
      ? call(endpoints.restoreCompany, { workspaceId: workspace.id, companyId: id }, null)
      : call(endpoints.restoreContact, { workspaceId: workspace.id, contactId: id }, null));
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
