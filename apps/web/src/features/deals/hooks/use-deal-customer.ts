import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useCreateCompany } from "@/features/customers/api/mutations";
import { companiesQuery, contactsQuery } from "@/features/customers/api/queries";
import { newCompany } from "@/features/customers/model/company";
import { useShell } from "@/hooks/use-shell";

/** What is chosen, while the list with its name is not here. */
const unnamed = (id: string | null | undefined, list: string, error: Error | null) =>
  id ? { id, name: error ? `The ${list} did not load` : `Loading ${list}…` } : null;

/** The customer of a new deal and who to talk to there. */
export function useDealCustomer(start: string | null) {
  const { workspace } = useShell();
  const { data: companies, error: noCompanies } = useQuery(companiesQuery(workspace.id));
  const { data: contacts, error: noContacts } = useQuery(contactsQuery(workspace.id));
  const [companyId, setCompanyId] = useState(start);
  /** Undefined until someone chooses. Then it is whoever is the main contact of the customer. */
  const [contactId, setContactId] = useState<string | null>();
  const create = useCreateCompany(workspace.id);
  const known = companies?.find(({ id }) => id === companyId) ?? null;
  const mainId = contactId === undefined ? known?.mainContact?.id : contactId;
  const contact = contacts
    ? contacts.find(({ id }) => id === mainId)
    : unnamed(mainId, "contacts", noContacts);
  const choose = (id: string | null) => {
    setCompanyId(id);
    setContactId(undefined);
  };
  return {
    companyId,
    /** Null until the companies are here, because they say who the main contact is. */
    known,
    /** What its button says meanwhile. */
    company: companies ? known : unnamed(companyId, "companies", noCompanies),
    isLoading: !companies,
    isFailed: !companies && noCompanies !== null,
    choose,
    add: (name: string) => {
      create.mutate(
        { id: crypto.randomUUID(), ...newCompany({ name }) },
        {
          onSuccess: ({ id }) => {
            choose(id);
          },
        },
      );
    },
    isAdding: create.isPending,
    error: create.error,
    contact: contact ?? null,
    setContactId,
  };
}
