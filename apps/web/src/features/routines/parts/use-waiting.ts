import type { ListedRoutine } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { inboxQuery } from "@/features/inbox/api/queries";
import { useShell } from "@/hooks/use-shell";

/** What its runs ask of whoever looks, the oldest first. */
export function useWaiting({ id }: Pick<ListedRoutine, "id">) {
  const { workspace } = useShell();
  const { data } = useQuery(inboxQuery(workspace.id));
  return (data?.waiting ?? []).filter(({ routineRun }) => routineRun?.routineId === id);
}
