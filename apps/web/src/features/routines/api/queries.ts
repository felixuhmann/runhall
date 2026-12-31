import { endpoints } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { threadsKey } from "@/features/threads/api/queries";
import { call } from "@/lib/api/call";

/** The routines of an agent that this person sees. */
export const agentRoutinesQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "routines", agentId],
    queryFn: ({ signal }) => call(endpoints.agentRoutines, { workspaceId, agentId }, null, signal),
    refetchInterval: 5000,
  });

/** One routine with its last runs, which go on while it is open. */
export const routineQuery = (workspaceId: string, routineId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "routine", routineId],
    queryFn: ({ signal }) => call(endpoints.routine, { workspaceId, routineId }, null, signal),
    refetchInterval: 5000,
  });

/** The routines in Trash that this person can restore. */
export const trashedRoutinesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "routines-trash"],
    queryFn: ({ signal }) => call(endpoints.trashedRoutines, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });
