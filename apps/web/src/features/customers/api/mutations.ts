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
import { hashKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { meKey, workspaceKey } from "@/lib/api/keys";
import { editsOf, useChange, useConfirmedChange } from "@/lib/api/use-change";
import { mergeQuery } from "./queries.ts";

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
  useConfirmedChange(
    workspaceId,
    (id: string) => call(api.contacts.delete, { param: { workspaceId, contactId: id } }),
    contactId,
    editsOf(contactId),
  );

/**
 * The other one becomes a part of the one that stays. Then the two cannot be compared any more, so
 * their preview is left out of what loads again. After a refusal it loads too, to look at it anew.
 */
export function useMergeCustomers(
  workspaceId: string,
  kind: CustomerKind,
  staysId: string,
  otherId: string,
) {
  const client = useQueryClient();
  const preview = hashKey(mergeQuery(workspaceId, { kind, id: staysId }, otherId).queryKey);
  return useMutation({
    mutationFn: (input: MergeInput): Promise<CustomerName> =>
      kind === "company"
        ? call(api.companies.merge, {
            param: { workspaceId, otherId, companyId: staysId },
            json: input,
          })
        : call(api.contacts.merge, {
            param: { workspaceId, otherId, contactId: staysId },
            json: input,
          }),
    onSettled: (_, error) =>
      Promise.all([
        client.invalidateQueries({
          queryKey: workspaceKey(workspaceId),
          predicate: ({ queryHash }) => error !== null || queryHash !== preview,
        }),
        client.invalidateQueries({ queryKey: meKey }),
      ]),
  });
}

export const useTrashCustomer = (workspaceId: string, kind: CustomerKind, id: string) =>
  useConfirmedChange(
    workspaceId,
    (it: { kind: CustomerKind; id: string }) =>
      it.kind === "company"
        ? call(api.companies.trash, { param: { workspaceId, companyId: it.id } })
        : call(api.contacts.trash, { param: { workspaceId, contactId: it.id } }),
    { kind, id },
    editsOf(id),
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
