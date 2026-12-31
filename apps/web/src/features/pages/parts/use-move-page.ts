import { endpoints } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { pagesQuery } from "@/features/pages/api/queries";
import { withMoved } from "@/features/pages/model/pages";
import type { PageMove } from "@/features/pages/model/pages";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";

/** Moves a page in the list at once, and back if the server refuses. */
export function useMovePage(workspaceId: string) {
  const client = useQueryClient();
  const { queryKey } = pagesQuery(workspaceId);
  const { mutateAsync } = useChange(
    workspaceId,
    async (move: PageMove) => {
      const { pageId, ...place } = move;
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, (pages) => pages && withMoved(pages, workspaceId, move));
      client.setQueryData(queryKey, await call(endpoints.movePage, { workspaceId, pageId }, place));
    },
    "move",
  );
  // The promise, because callbacks of `mutate` end with the dialog that closes on the choice.
  return (move: PageMove, onDone?: () => void) =>
    void mutateAsync(move).then(onDone, (error: unknown) => toast.error(explain(error)));
}
