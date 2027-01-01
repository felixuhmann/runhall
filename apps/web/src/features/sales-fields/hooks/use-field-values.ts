import type { FieldValues, SalesKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { companiesQuery, contactsQuery } from "@/features/customers/api/queries";
import { dealsQuery } from "@/features/deals/api/queries";
import { useShell } from "@/hooks/use-shell";

/** The values of every company, contact or deal. Undefined until they are here. */
export function useFieldValues(kind: SalesKind): Array<FieldValues> | undefined {
  const { workspace } = useShell();
  const deals = useQuery({ ...dealsQuery(workspace.id), enabled: kind === "deal" });
  const companies = useQuery({ ...companiesQuery(workspace.id), enabled: kind === "company" });
  const contacts = useQuery({ ...contactsQuery(workspace.id), enabled: kind === "contact" });
  const rows = { deal: deals.data?.deals, company: companies.data, contact: contacts.data }[kind];
  return rows?.map(({ fields }) => fields);
}
export type Values = ReturnType<typeof useFieldValues>;
