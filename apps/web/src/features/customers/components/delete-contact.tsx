import type { CustomerName } from "@company/shared";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { useDeleteContact } from "@/features/customers/api/mutations";
import { useShell } from "@/hooks/use-shell";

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
  const remove = useDeleteContact(workspace.id, id);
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
