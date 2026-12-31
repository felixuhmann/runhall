import type { CustomerKind } from "@company/shared";
import { Layers, ListFilter, X } from "lucide-react";
import type { ReactNode } from "react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { customersPath } from "@/features/customers/model/address";
import type { View } from "@/features/customers/model/address";
import { manyCustomers } from "@/features/customers/model/names";
import { customerIcon } from "@/features/customers/parts/icons";
import { ImportButton } from "@/features/sales-import/parts/list-menu";
import { useShell } from "@/hooks/use-shell";

const none: Record<CustomerKind, Record<View, { title: string; body: string }>> = {
  company: {
    all: {
      title: "No companies yet",
      body: "Customers, prospects and partners, with who works there and who looks after them.",
    },
    mine: {
      title: "You own no company",
      body: "Companies with you as their owner show up here.",
    },
  },
  contact: {
    all: {
      title: "No contacts yet",
      body: "People at your customers. The address of a contact finds their company.",
    },
    mine: {
      title: "You own no contact",
      body: "Contacts with you as their owner show up here.",
    },
  },
};

/** For a view that holds none at all. */
export function NoCustomers({
  kind,
  view,
  create,
}: {
  kind: CustomerKind;
  view: View;
  /** The button that adds one. */
  create: ReactNode;
}) {
  const { workspace } = useShell();
  return (
    <EmptyState icon={customerIcon[kind]} {...none[kind][view]}>
      {view === "all" ? (
        <>
          {create}
          <ImportButton kind={kind} />
        </>
      ) : (
        <LinkButton icon={Layers} variant="outline" to={customersPath(workspace.id, kind)}>
          All {manyCustomers[kind]}
        </LinkButton>
      )}
    </EmptyState>
  );
}

export const NoMatch = ({ kind, onClear }: { kind: CustomerKind; onClear: () => void }) => (
  <EmptyState
    icon={ListFilter}
    title={`No ${manyCustomers[kind]} match`}
    body={`Other ${manyCustomers[kind]} in this list are hidden by your words and filters.`}
  >
    <Button variant="outline" onClick={onClear}>
      <X aria-hidden data-icon="inline-start" />
      Clear all
    </Button>
  </EmptyState>
);
