import type { SalesKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { InTrash } from "@/components/common/trash";
import { trashedCustomersQuery } from "@/features/customers/api/queries";
import { RestoreCustomer } from "@/features/customers/components/restore-customer";
import { useShell } from "@/hooks/use-shell";

const inTrash: Record<SalesKind, string> = {
  company:
    "The contacts and deals that went along come back with it, and its projects and issues have it as customer again.",
  contact: "Everything about this contact is still there.",
  deal: "Everything about this deal is still there.",
};

/** A company, contact or deal that cannot be opened. */
export function MissingCustomer({ kind, id }: { kind: SalesKind; id: string }) {
  const { workspace } = useShell();
  return (
    <InTrash
      query={useQuery(trashedCustomersQuery(workspace.id))}
      isIt={(each) => each.id === id && each.kind === kind}
    >
      {(customer) => ({
        name: customer.name,
        body: inTrash[kind],
        restore: <RestoreCustomer customer={customer} />,
      })}
    </InTrash>
  );
}
