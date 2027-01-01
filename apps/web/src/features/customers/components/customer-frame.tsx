import type { ReactNode } from "react";
import { Screen } from "@/components/common/screen";
import { trailTo } from "@/features/customers/model/address";
import { useShell } from "@/hooks/use-shell";
import { CustomerActions } from "./customer-actions.tsx";
import type { OpenCustomer } from "./trash-customer.tsx";

/** The screen of one company or contact. A tab that has something to add shows that in the bar instead. */
export function CustomerFrame({
  kind,
  customer,
  actions,
  tools,
  children,
}: OpenCustomer & { actions?: ReactNode; tools?: ReactNode; children: ReactNode }) {
  const { workspace } = useShell();
  return (
    <Screen
      isFilled
      title={customer.name}
      trail={trailTo(workspace.id, kind)}
      actions={
        actions === undefined ? <CustomerActions kind={kind} customer={customer} /> : actions
      }
      tools={tools}
    >
      {children}
    </Screen>
  );
}
