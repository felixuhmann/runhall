import type { CustomerKind, CustomerName } from "@company/shared";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { manyCustomers } from "@/features/customers/model/names";
import { ChooseOther } from "./choose-other.tsx";
import { MergeForm } from "./merge-form.tsx";

/** Makes this one and another one that someone picks a single one. */
export function MergeDialog({
  kind,
  customer,
  onClose,
}: {
  kind: CustomerKind;
  customer: CustomerName;
  onClose: () => void;
}) {
  const [other, setOther] = useState<CustomerName | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={() => {
        if (!isSaving) {
          onClose();
        }
      }}
    >
      <DialogContent
        className="max-h-svh overflow-y-auto wrap-anywhere sm:max-w-2xl"
        showCloseButton={!isSaving}
      >
        <DialogHeader>
          <DialogTitle>
            {other ? `Merge two ${manyCustomers[kind]}` : `Merge ${customer.name} with`}
          </DialogTitle>
          <DialogDescription>
            {other
              ? "One stays, and everything of the other one goes to it. This cannot be undone."
              : `Pick the other ${kind}. You see both side by side next.`}
          </DialogDescription>
        </DialogHeader>
        {other ? (
          <MergeForm kind={kind} two={[customer, other]} onSaving={setIsSaving} onClose={onClose} />
        ) : (
          <ChooseOther kind={kind} without={customer.id} onChoose={setOther} />
        )}
      </DialogContent>
    </Dialog>
  );
}
