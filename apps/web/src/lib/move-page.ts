import { endpoints } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { call } from "./api.ts";
import { explain } from "./messages.ts";
import { withMoved } from "./pages.ts";
import type { PageMove } from "./pages.ts";
import { pagesQuery, useChange } from "./queries.ts";

/** Moves a page in the list at once, and back if the server refuses. */
export function useMovePage(workspaceId: string) {
  const client = useQueryClient();
  const { queryKey } = pagesQuery(workspaceId);
  const { mutate } = useChange(
    workspaceId,
    async (move: PageMove) => {
      const { pageId, ...place } = move;
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, (pages) => pages && withMoved(pages, workspaceId, move));
      client.setQueryData(queryKey, await call(endpoints.movePage, { workspaceId, pageId }, place));
    },
    "move",
  );
  return (move: PageMove, onDone?: () => void) => {
    mutate(move, {
      onSuccess: () => onDone?.(),
      onError: (error) => toast.error(explain(error)),
    });
  };
}
