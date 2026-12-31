import { endpoints } from "@company/shared";
import type { CustomerName } from "@company/shared";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";

/** For good and at once, as someone may ask of a company that keeps their data. */
export function DeleteContact({
  contact: { id, name },
  isOpen,
  onOpenChange,
  onDone,
}: {
  contact: CustomerName;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onDone?: () => void;
}) {
  const { workspace } = useShell();
  const remove = useChange(workspace.id, () =>
    call(endpoints.deleteContact, { workspaceId: workspace.id, contactId: id }, null),
  );
  return (
    <Confirm
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      icon={Trash2}
      title={`Delete ${name} now?`}
      body="The name, addresses, phone number and link are gone at once, also from the history of the company. Threads and pages that name them stay as they are. This cannot be undone."
      typed={name}
      action="Delete now"
      mutation={remove}
      onDone={() => {
        toast.success("The contact is deleted.");
        onDone?.();
      }}
    />
  );
}
