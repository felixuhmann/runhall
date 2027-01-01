import { api } from "@company/shared";
import type { HistoryPlace } from "@company/shared";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { threadsKey } from "@/features/threads/api/queries";
import { call } from "@/lib/api/call";

/** The routines of an agent that this person sees. */
export const agentRoutinesQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "routines", agentId],
    queryFn: ({ signal }) =>
      call(api.routines.listOfAgent, { param: { workspaceId, agentId } }, { signal }),
    refetchInterval: 5000,
  });

/** The tools that this agent can look with for a routine. */
export const watchableQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "watchable-tools", agentId],
    queryFn: ({ signal }) =>
      call(api.routines.listWatchable, { param: { workspaceId, agentId } }, { signal }),
  });

/** One routine with its last runs, which go on while it is open. */
export const routineQuery = (workspaceId: string, routineId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "routine", routineId],
    queryFn: ({ signal }) =>
      call(api.routines.read, { param: { workspaceId, routineId } }, { signal }),
    refetchInterval: 5000,
  });

/** The routines in Trash that this person can restore. */
export const trashedRoutinesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "routines-trash"],
    queryFn: ({ signal }) => call(api.routines.listTrash, { param: { workspaceId } }, { signal }),
    refetchInterval: 5000,
  });

/** What agents proposed and nobody decided about yet. */
export const suggestionsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "routine-suggestions"],
    queryFn: ({ signal }) =>
      call(api.routines.listSuggestions, { param: { workspaceId } }, { signal }),
    refetchInterval: 5000,
  });

/** One of them, also after someone added or dismissed it. */
export const suggestionQuery = (workspaceId: string, suggestionId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "routine-suggestion", suggestionId],
    queryFn: ({ signal }) =>
      call(api.routines.readSuggestion, { param: { workspaceId, suggestionId } }, { signal }),
    // Someone can still dismiss it elsewhere. After that it stays as it is.
    refetchInterval: ({ state }) => (state.data?.state === "open" ? 5000 : false),
  });

/** All routines that this person sees. */
export const routinesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "all-routines"],
    queryFn: ({ signal }) => call(api.routines.list, { param: { workspaceId } }, { signal }),
    refetchInterval: 5000,
  });

export const historyQuery = (workspaceId: string, routineId: string) =>
  infiniteQueryOptions({
    queryKey: [...threadsKey(workspaceId), "routine-history", routineId],
    queryFn: ({ pageParam: before, signal }) =>
      call(
        api.routines.readHistory,
        { param: { workspaceId, routineId }, json: { before } },
        { signal },
      ),
    initialPageParam: null as HistoryPlace | null,
    getNextPageParam: ({ next }) => next,
    refetchInterval: 5000,
  });
