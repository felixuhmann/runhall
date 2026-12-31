import type { ReactNode } from "react";
import { Screen } from "@/components/common/screen";
import { trailTo } from "@/features/customers/model/address";
import { useShell } from "@/hooks/use-shell";
import type { Named } from "./customer-actions.tsx";
import { CustomerActions } from "./customer-actions.tsx";

export function CustomerFrame({
  kind,
  customer,
  tools,
  children,
}: Named & { tools?: ReactNode; children: ReactNode }) {
  const { workspace } = useShell();
  return (
    <Screen
      isFilled
      title={customer.name}
      trail={trailTo(workspace.id, kind)}
      actions={<CustomerActions kind={kind} customer={customer} />}
      tools={tools}
    >
      {children}
    </Screen>
  );
}
