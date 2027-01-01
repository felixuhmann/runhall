import { TRASH_DAYS } from "@company/shared";
import type { Company, Contact, CustomerKind } from "@company/shared";
import { TrashConfirm } from "@/components/common/trash-confirm";
import { useTrashCustomer } from "@/features/customers/api/mutations";
import { countCustomers } from "@/features/customers/model/names";
import { useShell } from "@/hooks/use-shell";

export interface OpenCustomer {
  kind: CustomerKind;
  customer: Company | Contact;
}

/** The contacts and deals of a company go along. */
export function TrashCustomer({
  kind,
  customer,
  isOpen,
  onOpenChange,
  onDone,
}: OpenCustomer & { isOpen: boolean; onOpenChange: () => void; onDone: () => void }) {
  const { workspace } = useShell();
  const { id, name } = customer;
  const trash = useTrashCustomer(workspace.id, kind, id);
  const along =
    "contacts" in customer
      ? { contact: customer.contacts.length, deal: customer.dealCount }
      : { contact: 0, deal: 0 };
  const count = along.contact + along.deal;
  const goes = count === 0 ? "" : `${countCustomers(along)} ${count === 1 ? "goes" : "go"} along. `;
  const stays =
    kind === "company"
      ? "Its projects and issues stay, without this customer until it is restored. "
      : "";
  return (
    <TrashConfirm
      name={name}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      body={`${goes}${stays}You can restore the ${kind} for ${TRASH_DAYS} days.`}
      mutation={trash}
      onDone={onDone}
    />
  );
}
