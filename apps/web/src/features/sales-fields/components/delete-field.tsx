import { usesOf } from "@company/shared";
import type { FieldChoice, SalesField } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { describeUses } from "@/features/customers/model/wording";
import { useDeleteFromSettings } from "@/features/sales-fields/api/mutations";
import { fieldUsesQuery } from "@/features/sales-fields/api/queries";
import { describeRefusal } from "@/features/sales-fields/hooks/use-sales-settings";
import { useShell } from "@/hooks/use-shell";

export function DeleteField({
  field,
  choice,
  onClose,
}: {
  field: SalesField;
  /** Null deletes the whole field. */
  choice: FieldChoice | null;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const { data, error } = useQuery(fieldUsesQuery(workspace.id, field.id));
  const [what, { id, name }] = choice ? (["choice", choice] as const) : (["field", field] as const);
  const remove = useDeleteFromSettings(
    workspace.id,
    choice ? { change: "deleteChoice", fieldId: field.id, id } : { change: "deleteField", id },
  );
  const counting = error ? describeRefusal(error) : "Counting where it is used…";
  const uses = data ? describeUses(field.kind, usesOf(data, choice)) : counting;
  return (
    <Confirm
      isOpen
      onOpenChange={onClose}
      icon={Trash2}
      title={`Delete the ${what} ${name}?`}
      body={`${uses} Nobody can undo this.`}
      isIncomplete={!data}
      action={`Delete ${what}`}
      mutation={remove}
      onDone={() => {
        toast.success(`${name} is deleted.`);
      }}
    />
  );
}
