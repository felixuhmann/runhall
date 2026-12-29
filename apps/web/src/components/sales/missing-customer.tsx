import type { SalesKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { EmptyState, Loading, Unavailable } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { RestoreCustomer } from "@/components/sales/restore-customer";
import { Screen } from "@/components/screen";
import { useShell } from "@/hooks/use-shell";
import { trashedCustomersQuery } from "@/lib/queries";

const inTrash: Record<SalesKind, string> = {
  company:
    "The contacts and deals that went along come back with it, and its projects and issues have it as customer again.",
  contact: "Everything about this contact is still there.",
  deal: "Everything about this deal is still there.",
};

/** What is in Trash can come back. The rest is out of reach. */
export function MissingCustomer({ kind, id }: { kind: SalesKind; id: string }) {
  const { workspace } = useShell();
  const { data, isPending } = useQuery(trashedCustomersQuery(workspace.id));
  const trashed = data?.find((each) => each.id === id && each.kind === kind);
  return (
    <Screen>
      {trashed ? (
        <EmptyState
          icon={Trash2}
          title={<Heading title={`${trashed.name} is in Trash`} />}
          body={inTrash[kind]}
        >
          <RestoreCustomer customer={trashed} />
        </EmptyState>
      ) : isPending ? (
        <Loading />
      ) : (
        <Unavailable workspace={workspace} />
      )}
    </Screen>
  );
}
