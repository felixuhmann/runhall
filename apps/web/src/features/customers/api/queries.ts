import { api } from "@company/shared";
import type { CustomerKind } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

export const companiesKey = (workspaceId: string) => [...workspaceKey(workspaceId), "companies"];
export const companiesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: companiesKey(workspaceId),
    queryFn: ({ signal }) => call(api.companies.list, { param: { workspaceId } }, { signal }),
    refetchInterval: 5000,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const companyQuery = (workspaceId: string, companyId: string) =>
  queryOptions({
    queryKey: [...companiesKey(workspaceId), companyId],
    queryFn: ({ signal }) =>
      call(api.companies.read, { param: { workspaceId, companyId } }, { signal }),
    refetchInterval: 5000,
  });

export const contactsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "contacts"],
    queryFn: ({ signal }) => call(api.contacts.list, { param: { workspaceId } }, { signal }),
    refetchInterval: 5000,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const contactQuery = (workspaceId: string, contactId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "contact", contactId],
    queryFn: ({ signal }) =>
      call(api.contacts.read, { param: { workspaceId, contactId } }, { signal }),
    refetchInterval: 5000,
  });

/** Of two companies or contacts that become one. */
export const mergeQuery = (
  workspaceId: string,
  { kind, id }: { kind: CustomerKind; id: string },
  otherId: string,
) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "merge", kind, id, otherId],
    queryFn: ({ signal }) =>
      kind === "company"
        ? call(
            api.companies.previewMerge,
            { param: { workspaceId, companyId: id, otherId } },
            { signal },
          )
        : call(
            api.contacts.previewMerge,
            { param: { workspaceId, contactId: id, otherId } },
            { signal },
          ),
  });

export const trashedCustomersQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "customers-trash"],
    queryFn: ({ signal }) => call(api.customers.listTrash, { param: { workspaceId } }, { signal }),
  });
