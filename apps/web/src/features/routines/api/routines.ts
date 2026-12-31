import { endpoints } from "@company/shared";
import type { ListedRoutine } from "@company/shared";
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { agentPath, onlyMePath } from "@/features/agents/model/agents";
import { canRun, writing } from "@/features/routines/model/routines";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { inboxQuery, threadsKey, useChange, useRoutineChange } from "@/lib/queries";

/** All routines that this person sees. */
export const routinesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "all-routines"],
    queryFn: ({ signal }) => call(endpoints.routines, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

export const trashedRoutinesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "routines-trash"],
    queryFn: ({ signal }) => call(endpoints.trashedRoutines, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

export const historyQuery = (workspaceId: string, routineId: string) =>
  infiniteQueryOptions({
    queryKey: [...threadsKey(workspaceId), "routine-history", routineId],
    queryFn: ({ pageParam: before, signal }) =>
      call(endpoints.routineHistory, { workspaceId, routineId }, { before }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: ({ next }) => next,
    refetchInterval: 5000,
  });

const useTarget = (routineId: string) => ({ workspaceId: useShell().workspace.id, routineId });

export function useStart(routineId: string) {
  const target = useTarget(routineId);
  return useRoutineChange(target.workspaceId, () =>
    call(endpoints.startRoutine, target, { runId: crypto.randomUUID() }),
  );
}

/** Runs it now, and switches one on again that was paused. */
export function useRetry(routine: ListedRoutine) {
  const target = useTarget(routine.id);
  return useRoutineChange(target.workspaceId, async () => {
    if (routine.state === "paused" && canRun(routine)) {
      await call(endpoints.changeRoutine, target, { change: "resume" });
    }
    return call(endpoints.startRoutine, target, { runId: crypto.randomUUID() });
  });
}

export function useTrash(routineId: string) {
  const target = useTarget(routineId);
  return useChange(target.workspaceId, () => call(endpoints.trashRoutine, target, null));
}

export function useRestore(routineId: string) {
  const target = useTarget(routineId);
  return useRoutineChange(target.workspaceId, () => call(endpoints.restoreRoutine, target, null));
}

/** Its trouble so far is no longer news to this person, here and in the inbox. */
export function useRead({ id, trouble }: ListedRoutine) {
  const target = useTarget(id);
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const [latest] = trouble;
      if (latest) {
        await call(endpoints.readRoutineNews, target, { through: latest.at });
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: threadsKey(target.workspaceId) }),
  });
}

/** What its runs ask of whoever looks, the oldest first. */
export function useWaiting({ id }: Pick<ListedRoutine, "id">) {
  const { workspace } = useShell();
  const { data } = useQuery(inboxQuery(workspace.id));
  return (data?.waiting ?? []).filter(({ routineRun }) => routineRun?.routineId === id);
}

/** Its agent changes it, in a new thread that the same people see. */
export function useEdit({ name, isShared, agent }: ListedRoutine) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  return () =>
    void navigate((isShared ? agentPath : onlyMePath)(workspace.id, agent.id), {
      state: writing(`Edit your routine “${name}”: `),
    });
}
