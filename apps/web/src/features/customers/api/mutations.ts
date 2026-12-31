import { endpoints } from "@company/shared";
import type {
  ChangeCompanyInput,
  ChangeContactInput,
  CreateCompanyInput,
  CreateContactInput,
  CustomerKind,
  CustomerName,
  MergeInput,
  SalesRef,
} from "@company/shared";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";

export const changeCompany = (workspaceId: string, companyId: string, input: ChangeCompanyInput) =>
  call(endpoints.changeCompany, { workspaceId, companyId }, input);

export const changeContact = (workspaceId: string, contactId: string, input: ChangeContactInput) =>
  call(endpoints.changeContact, { workspaceId, contactId }, input);

export const useCreateCompany = (workspaceId: string) =>
  useChange(workspaceId, (input: CreateCompanyInput) =>
    call(endpoints.createCompany, { workspaceId }, input),
  );

export const useCreateContact = (workspaceId: string) =>
  useChange(workspaceId, (input: CreateContactInput) =>
    call(endpoints.createContact, { workspaceId }, input),
  );

/** For good, not into Trash. */
export const useDeleteContact = (workspaceId: string, contactId: string) =>
  useChange(workspaceId, () => call(endpoints.deleteContact, { workspaceId, contactId }, null));

/** The other one becomes a part of the one that stays. */
export const useMergeCustomers = (
  workspaceId: string,
  kind: CustomerKind,
  staysId: string,
  otherId: string,
) =>
  useChange(workspaceId, (input: MergeInput): Promise<CustomerName> =>
    kind === "company"
      ? call(endpoints.mergeCompanies, { workspaceId, otherId, companyId: staysId }, input)
      : call(endpoints.mergeContacts, { workspaceId, otherId, contactId: staysId }, input),
  );

export const useTrashCustomer = (workspaceId: string, kind: CustomerKind, id: string) =>
  useChange(workspaceId, () =>
    kind === "company"
      ? call(endpoints.trashCompany, { workspaceId, companyId: id }, null)
      : call(endpoints.trashContact, { workspaceId, contactId: id }, null),
  );

/** Also brings back a deal, because one screen says of all three that they are in Trash. */
export const useRestoreCustomer = (workspaceId: string, kind: SalesRef["kind"], id: string) =>
  useChange(workspaceId, async () => {
    switch (kind) {
      case "company":
        await call(endpoints.restoreCompany, { workspaceId, companyId: id }, null);
        break;
      case "contact":
        await call(endpoints.restoreContact, { workspaceId, contactId: id }, null);
        break;
      case "deal":
        await call(endpoints.restoreDeal, { workspaceId, dealId: id }, null);
    }
  });
