import type { Routine } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { threadsKey } from "@/features/threads/api/queries";
import { routineQuery } from "./queries.ts";

/** A change to a routine that answers with it as it is now. */
export function useRoutineChange<Input = void>(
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
