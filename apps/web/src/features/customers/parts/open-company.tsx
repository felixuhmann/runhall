import type { CustomerName } from "@company/shared";
import { OpenLink } from "@/components/common/open-link";
import { customerPath } from "@/features/customers/model/customers";
import { useShell } from "@/hooks/use-shell";

/** Stands beside the picker of a company, whose name opens the menu. */
export function OpenCompany({ company: { id, name } }: { company: CustomerName }) {
  const { workspace } = useShell();
  return <OpenLink name={name} to={customerPath(workspace.id, { kind: "company", id })} />;
}
