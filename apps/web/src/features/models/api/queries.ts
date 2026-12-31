import { endpoints } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** What anyone may start a thread on. */
export const modelChoicesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "model-choices"],
    queryFn: ({ signal }) => call(endpoints.modelChoices, { workspaceId }, null, signal),
  });

export const modelsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "models"],
    queryFn: ({ signal }) => call(endpoints.modelSettings, { workspaceId }, null, signal),
  });

/** Asks the endpoint once for each time the list opens, not again while someone chooses. */
export const offeredQuery = (workspaceId: string, connectionId: string) =>
  queryOptions({
    queryKey: ["offered", workspaceId, connectionId],
    queryFn: ({ signal }) =>
      call(endpoints.offeredModels, { workspaceId, connectionId }, null, signal),
    staleTime: Infinity,
    gcTime: 0,
  });
