import type { CustomerName } from "@company/shared";
import { ArrowUpRight } from "lucide-react";
import { LinkButton } from "@/components/buttons";
import { useShell } from "@/hooks/use-shell";
import { customerPath } from "@/lib/customers";

/** Stands beside the picker of a company, whose name opens the menu. */
export function OpenCompany({ company: { id, name } }: { company: CustomerName }) {
  const { workspace } = useShell();
  return (
    <LinkButton
      icon={ArrowUpRight}
      variant="ghost"
      size="icon-sm"
      title={`Open ${name}`}
      to={customerPath(workspace.id, { kind: "company", id })}
    >
      <span className="sr-only">Open {name}</span>
    </LinkButton>
  );
}
