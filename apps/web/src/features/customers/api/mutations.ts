import { api } from "@company/shared";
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
  call(api.companies.change, { param: { workspaceId, companyId }, json: input });

export const changeContact = (workspaceId: string, contactId: string, input: ChangeContactInput) =>
  call(api.contacts.change, { param: { workspaceId, contactId }, json: input });

export const useCreateCompany = (workspaceId: string) =>
  useChange(workspaceId, (input: CreateCompanyInput) =>
    call(api.companies.create, { param: { workspaceId }, json: input }),
  );

export const useCreateContact = (workspaceId: string) =>
  useChange(workspaceId, (input: CreateContactInput) =>
    call(api.contacts.create, { param: { workspaceId }, json: input }),
  );

/** For good, not into Trash. */
export const useDeleteContact = (workspaceId: string, contactId: string) =>
  useChange(workspaceId, () => call(api.contacts.delete, { param: { workspaceId, contactId } }));

/** The other one becomes a part of the one that stays. */
export const useMergeCustomers = (
  workspaceId: string,
  kind: CustomerKind,
  staysId: string,
  otherId: string,
) =>
  useChange(workspaceId, (input: MergeInput): Promise<CustomerName> =>
    kind === "company"
      ? call(api.companies.merge, {
          param: { workspaceId, otherId, companyId: staysId },
          json: input,
        })
      : call(api.contacts.merge, {
          param: { workspaceId, otherId, contactId: staysId },
          json: input,
        }),
  );

export const useTrashCustomer = (workspaceId: string, kind: CustomerKind, id: string) =>
  useChange(workspaceId, () =>
    kind === "company"
      ? call(api.companies.trash, { param: { workspaceId, companyId: id } })
      : call(api.contacts.trash, { param: { workspaceId, contactId: id } }),
  );

/** Also brings back a deal, because one screen says of all three that they are in Trash. */
export const useRestoreCustomer = (workspaceId: string, kind: SalesRef["kind"], id: string) =>
  useChange(workspaceId, async () => {
    switch (kind) {
      case "company":
        await call(api.companies.restore, { param: { workspaceId, companyId: id } });
        break;
      case "contact":
        await call(api.contacts.restore, { param: { workspaceId, contactId: id } });
        break;
      case "deal":
        await call(api.deals.restore, { param: { workspaceId, dealId: id } });
    }
  });
