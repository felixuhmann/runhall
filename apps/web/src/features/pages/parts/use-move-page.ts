import { toast } from "sonner";
import { useSaveMove } from "@/features/pages/api/mutations";
import type { PageMove } from "@/features/pages/model/pages";
import { explain } from "@/lib/api/explain";

/** Moves a page in the list at once, and back if the server refuses. */
export function useMovePage(workspaceId: string) {
  const { mutateAsync } = useSaveMove(workspaceId);
  // The promise, because callbacks of `mutate` end with the dialog that closes on the choice.
  return (move: PageMove, onDone?: () => void) =>
    void mutateAsync(move).then(onDone, (error: unknown) => toast.error(explain(error)));
}
