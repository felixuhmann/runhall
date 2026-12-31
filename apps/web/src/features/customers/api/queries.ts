import { endpoints } from "@company/shared";
import type { CustomerKind } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

export const companiesKey = (workspaceId: string) => [...workspaceKey(workspaceId), "companies"];
export const companiesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: companiesKey(workspaceId),
    queryFn: ({ signal }) => call(endpoints.companies, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const companyQuery = (workspaceId: string, companyId: string) =>
  queryOptions({
    queryKey: [...companiesKey(workspaceId), companyId],
    queryFn: ({ signal }) => call(endpoints.company, { workspaceId, companyId }, null, signal),
    refetchInterval: 5000,
  });

export const contactsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "contacts"],
    queryFn: ({ signal }) => call(endpoints.contacts, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const contactQuery = (workspaceId: string, contactId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "contact", contactId],
    queryFn: ({ signal }) => call(endpoints.contact, { workspaceId, contactId }, null, signal),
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
        ? call(endpoints.previewCompanyMerge, { workspaceId, companyId: id, otherId }, null, signal)
        : call(
            endpoints.previewContactMerge,
            { workspaceId, contactId: id, otherId },
            null,
            signal,
          ),
  });

export const trashedCustomersQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "customers-trash"],
    queryFn: ({ signal }) => call(endpoints.trashedCustomers, { workspaceId }, null, signal),
  });
