import type { SalesRef } from "@company/shared";
import { RestoreButton } from "@/components/common/trash";
import { useRestoreCustomer } from "@/features/customers/api/mutations";
import { manyCustomers } from "@/features/customers/model/names";
import { useShell } from "@/hooks/use-shell";

export function RestoreCustomer({
  customer: { id, kind, name },
  isSmall = false,
}: {
  customer: SalesRef;
  isSmall?: boolean;
}) {
  const { workspace } = useShell();
  return (
    <RestoreButton
      name={name}
      success={`${name} is back in the ${manyCustomers[kind]}.`}
      restore={useRestoreCustomer(workspace.id, kind, id)}
      isSmall={isSmall}
    />
  );
}
