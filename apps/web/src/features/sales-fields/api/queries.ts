import { api } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** Counted again for every question. */
export const fieldUsesQuery = (workspaceId: string, fieldId: string) =>
  queryOptions({
    queryKey: [...salesFieldsKey(workspaceId), fieldId],
    queryFn: ({ signal }) =>
      call(api.salesFields.countUses, { param: { workspaceId, fieldId } }, { signal }),
    gcTime: 0,
  });

const salesFieldsKey = (workspaceId: string) => [...workspaceKey(workspaceId), "sales fields"];
/** The fields that the team made for its companies, contacts and deals. */
export const salesFieldsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: salesFieldsKey(workspaceId),
    queryFn: ({ signal }) => call(api.salesFields.list, { param: { workspaceId } }, { signal }),
    refetchInterval: 5000,
  });
