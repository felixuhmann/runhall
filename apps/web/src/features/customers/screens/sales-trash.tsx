import type { SalesKind, TrashedCustomer } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Building2, UserX } from "lucide-react";
import { useState } from "react";
import { Screen } from "@/components/common/screen";
import { TrashList } from "@/components/common/trash";
import { Button } from "@/components/ui/button";
import { TableCell } from "@/components/ui/table";
import { trashedCustomersQuery } from "@/features/customers/api/queries";
import { DeleteContact } from "@/features/customers/components/delete-contact";
import { RestoreCustomer } from "@/features/customers/components/restore-customer";
import { salesPath } from "@/features/customers/model/address";
import { customerIcon } from "@/features/customers/parts/icons";
import { useShell } from "@/hooks/use-shell";

export function SalesTrash() {
  const { workspace } = useShell();
  const [deleting, setDeleting] = useState<TrashedCustomer | null>(null);
  return (
    <Screen title="Trash" trail={[{ label: "Sales", to: salesPath(workspace.id) }]}>
      <TrashList
        query={useQuery(trashedCustomersQuery(workspace.id))}
        what="Companies, contacts and deals"
        columns={["Name"]}
        cells={(customer) => <TrashedName customer={customer} />}
        actions={(customer) => (
          <span className="flex justify-end gap-2">
            {customer.kind === "contact" ? (
              <Button
                variant="outline"
                size="sm"
                aria-label={`Delete ${customer.name} now`}
                onClick={() => {
                  setDeleting(customer);
                }}
              >
                <UserX aria-hidden data-icon="inline-start" />
                Delete now
              </Button>
            ) : null}
            <RestoreCustomer customer={customer} isSmall />
          </span>
        )}
      />
      {deleting ? (
        <DeleteContact
          contact={deleting}
          isOpen
          onOpenChange={() => {
            setDeleting(null);
          }}
        />
      ) : null}
    </Screen>
  );
}

const kindName: Record<SalesKind, string> = {
  company: "Company",
  contact: "Contact",
  deal: "Deal",
};

function TrashedName({ customer }: { customer: TrashedCustomer }) {
  const { kind, name, withCompany } = customer;
  const Icon = customerIcon[kind];
  return (
    <TableCell className="w-full max-w-0">
      <span className="flex min-w-0 items-center gap-3">
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span title={name} className="truncate">
          {name}
        </span>
      </span>
      <span className="flex min-w-0 items-center gap-1 pl-7 text-xs text-muted-foreground">
        {kindName[kind]}
        {withCompany ? (
          <>
            {" · went along with "}
            <Building2 aria-hidden className="size-3 shrink-0" />
            <span className="truncate">{withCompany.name}</span>
          </>
        ) : null}
      </span>
    </TableCell>
  );
}
