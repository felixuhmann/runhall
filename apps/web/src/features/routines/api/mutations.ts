import { api } from "@company/shared";
import type { ListedRoutine, Routine } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { canRun } from "@/features/routines/model/routines";
import { threadsKey } from "@/features/threads/api/queries";
import { useOneAtATime } from "@/hooks/use-one-at-a-time";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";
import { routineQuery } from "./queries.ts";

/** A change to a routine that answers with it as it is now. */
function useRoutineChange<Input = void>(
  workspaceId: string,
  mutationFn: (input: Input) => Promise<Routine>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (routine) => {
      client.setQueryData(routineQuery(workspaceId, routine.id).queryKey, routine);
    },
    onSettled: () => client.invalidateQueries({ queryKey: threadsKey(workspaceId) }),
  });
}

const useTarget = (routineId: string) => ({ workspaceId: useShell().workspace.id, routineId });

/** Resumes a routine with true, and pauses it with false. */
export function useSwitch(routineId: string) {
  const target = useTarget(routineId);
  return useRoutineChange(target.workspaceId, (isOn: boolean) =>
    call(api.routines.change, { param: target, json: { change: isOn ? "resume" : "pause" } }),
  );
}

/** Ends it for good, as when its work is over. */
export function useStop(routineId: string) {
  const target = useTarget(routineId);
  return useRoutineChange(target.workspaceId, () =>
    call(api.routines.change, { param: target, json: { change: "stop" } }),
  );
}

export function useStart(routineId: string) {
  const target = useTarget(routineId);
  return useOneAtATime(
    useRoutineChange(target.workspaceId, () =>
      call(api.routines.start, { param: target, json: { runId: crypto.randomUUID() } }),
    ),
  );
}

/** Runs it now, and switches one on again that was paused. */
export function useRetry(routine: ListedRoutine) {
  const target = useTarget(routine.id);
  return useOneAtATime(
    useRoutineChange(target.workspaceId, async () => {
      if (routine.state === "paused" && canRun(routine)) {
        await call(api.routines.change, { param: target, json: { change: "resume" } });
      }
      return call(api.routines.start, { param: target, json: { runId: crypto.randomUUID() } });
    }),
  );
}

export function useTrash(routineId: string) {
  const target = useTarget(routineId);
  return useChange(target.workspaceId, () => call(api.routines.trash, { param: target }));
}

export function useRestore(routineId: string) {
  const target = useTarget(routineId);
  return useRoutineChange(target.workspaceId, () => call(api.routines.restore, { param: target }));
}

/** Its trouble so far is no longer news to this person, here and in the inbox. */
export function useRead({ id, trouble }: Pick<ListedRoutine, "id" | "trouble">) {
  const target = useTarget(id);
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const [latest] = trouble;
      if (latest) {
        await call(api.routines.markRead, { param: target, json: { through: latest.at } });
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: threadsKey(target.workspaceId) }),
  });
}
