import type { SalesKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { customerIcon } from "@/components/sales/icons";
import { useShell } from "@/hooks/use-shell";
import { companiesQuery, contactsQuery, dealsQuery } from "@/lib/queries";

/** All links of one kind ask together, as those to issues do. */
function useCustomerNames(kind: SalesKind) {
  const { workspace } = useShell();
  const only = (wanted: SalesKind) => ({ enabled: kind === wanted, staleTime: 5000 });
  const companies = useQuery({ ...companiesQuery(workspace.id), ...only("company") });
  const contacts = useQuery({ ...contactsQuery(workspace.id), ...only("contact") });
  const deals = useQuery({ ...dealsQuery(workspace.id), ...only("deal") });
  return { company: companies.data, contact: contacts.data, deal: deals.data?.deals }[kind];
}

/** What a company, a contact or a deal is called now. */
export function CustomerName({ kind, id }: { kind: SalesKind; id: string }) {
  const all = useCustomerNames(kind);
  const Icon = customerIcon[kind];
  return (
    <>
      <Icon aria-hidden className="mr-1 inline size-4 align-text-bottom" />
      {all ? (all.find((it) => it.id === id)?.name ?? `A ${kind} that is gone`) : "…"}
    </>
  );
}
