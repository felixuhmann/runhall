import { api } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/**
 * What anyone may start a thread on. A computer is online a moment before it says what it runs, so
 * this asks again until it has, or until an answer fails.
 */
export const modelChoicesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "model-choices"],
    queryFn: ({ signal }) => call(api.models.listChoices, { param: { workspaceId } }, { signal }),
    refetchInterval: ({ state: { data, status } }) =>
      status === "success" && data?.isWaiting ? 2000 : false,
  });

export const modelsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "models"],
    queryFn: ({ signal }) => call(api.models.readSettings, { param: { workspaceId } }, { signal }),
  });

/** Asks the endpoint once for each time the list opens, not again while someone chooses. */
export const offeredQuery = (workspaceId: string, connectionId: string) =>
  queryOptions({
    queryKey: ["offered", workspaceId, connectionId],
    queryFn: ({ signal }) =>
      call(api.models.listOffered, { param: { workspaceId, connectionId } }, { signal }),
    staleTime: Infinity,
    gcTime: 0,
  });
