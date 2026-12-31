import type { SalesKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  companiesQuery,
  companyQuery,
  contactQuery,
  contactsQuery,
} from "@/features/customers/api/queries";
import { dealsQuery } from "@/features/deals/api/queries";
import { customerIcon } from "@/features/deals/parts/icons";
import { useShell } from "@/hooks/use-shell";

/** All links of one kind ask together, as those to issues do. */
function useCustomerNames(kind: SalesKind) {
  const { workspace } = useShell();
  const only = (wanted: SalesKind) => ({ enabled: kind === wanted, staleTime: 5000 });
  const companies = useQuery({ ...companiesQuery(workspace.id), ...only("company") });
  const contacts = useQuery({ ...contactsQuery(workspace.id), ...only("contact") });
  const deals = useQuery({ ...dealsQuery(workspace.id), ...only("deal") });
  return { company: companies.data, contact: contacts.data, deal: deals.data?.deals }[kind];
}

/** One that is in no list can have become part of another one, whose name counts then. */
function useMergedName(kind: SalesKind, id: string, isMissing: boolean) {
  const { workspace } = useShell();
  const only = (wanted: SalesKind) => ({
    enabled: isMissing && kind === wanted,
    refetchInterval: false as const,
  });
  const company = useQuery({ ...companyQuery(workspace.id, id), ...only("company") });
  const contact = useQuery({ ...contactQuery(workspace.id, id), ...only("contact") });
  const { data, isLoading } = kind === "company" ? company : contact;
  return { name: data?.name, isLoading };
}

/** What a company, a contact or a deal is called now. */
export function CustomerName({ kind, id }: { kind: SalesKind; id: string }) {
  const all = useCustomerNames(kind);
  const name = all?.find((it) => it.id === id)?.name;
  const merged = useMergedName(kind, id, all !== undefined && name === undefined);
  const Icon = customerIcon[kind];
  return (
    <>
      <Icon aria-hidden className="mr-1 inline size-4 align-text-bottom" />
      {all && !merged.isLoading ? (name ?? merged.name ?? `A ${kind} that is gone`) : "…"}
    </>
  );
}
