import { api } from "@company/shared";
import type { Page, PageAccessInput, SavePageInput } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { NEW_PAGE_TITLE } from "@/features/pages/model/address";
import { accessInput, withMoved } from "@/features/pages/model/tree";
import type { PageMove } from "@/features/pages/model/tree";
import { useOneAtATime } from "@/hooks/use-one-at-a-time";
import { call } from "@/lib/api/call";
import { codeOf } from "@/lib/api/refusal";
import { sendAndShow } from "@/lib/api/send-and-show";
import { editsOf, useChange, useConfirmedChange } from "@/lib/api/use-change";
import { pageQuery, pagesQuery, revisionsQuery } from "./queries.ts";

/** Creates an empty page. It starts with the readers of the page above it, if any. */
export function useCreatePage(workspaceId: string) {
  const client = useQueryClient();
  return useOneAtATime(
    useChange(workspaceId, async (parentId: string | null) => {
      const access: PageAccessInput = parentId
        ? accessInput((await client.query(pageQuery(workspaceId, parentId))).access)
        : { kind: "everyone" };
      const created = await call(api.pages.create, {
        param: { workspaceId },
        json: { title: NEW_PAGE_TITLE, body: "", parentId, access },
      });
      const { id, title } = created;
      client.setQueryData(pageQuery(workspaceId, id).queryKey, created);
      // The list may have loaded again since the server made the page, and then it has it already.
      client.setQueryData(pagesQuery(workspaceId).queryKey, (pages) =>
        pages?.some((page) => page.id === id)
          ? pages
          : pages?.concat({ id, title, parentId, restricted: access.kind === "selected" }),
      );
      return id;
    }),
  );
}

/** Saves without loading the whole workspace again, because it happens every few seconds. */
export function useSavePage(workspaceId: string, pageId: string) {
  const client = useQueryClient();
  const current = pageQuery(workspaceId, pageId);
  const { mutateAsync } = useMutation({
    mutationFn: ({ input, isLast }: { input: SavePageInput; isLast: boolean }) =>
      sendAndShow(client, current, () =>
        call(
          api.pages.save,
          { param: { workspaceId, pageId }, json: input },
          { keepalive: isLast },
        ),
      ),
    onSuccess: (saved) => {
      const { title } = client.getQueryData(current.queryKey) ?? saved;
      client.setQueryData(pagesQuery(workspaceId).queryKey, (pages) =>
        pages?.map((listed) => (listed.id === pageId ? { ...listed, title } : listed)),
      );
      void client.invalidateQueries(revisionsQuery(workspaceId, pageId));
    },
    onError: (error) => {
      if (codeOf(error) === "changed_elsewhere") {
        void client.invalidateQueries(current);
      }
    },
  });
  return (input: SavePageInput, isLast: boolean) => mutateAsync({ input, isLast });
}

/** Moves a page in the list at once. When the server refuses, the list loads as it was. */
export function useSaveMove(workspaceId: string) {
  const client = useQueryClient();
  const { queryKey } = pagesQuery(workspaceId);
  return useChange(
    workspaceId,
    async (move: PageMove) => {
      const { pageId, ...place } = move;
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, (pages) => pages && withMoved(pages, workspaceId, move));
      client.setQueryData(
        queryKey,
        await call(api.pages.move, { param: { workspaceId, pageId }, json: place }),
      );
    },
    "move",
  );
}

/** Quick clicks run one after another, and each starts from the answer to the one before. */
export function useSetPageAccess(workspaceId: string, page: Page) {
  const client = useQueryClient();
  const { queryKey } = pageQuery(workspaceId, page.id);
  return useChange(
    workspaceId,
    async (next: (now: PageAccessInput) => PageAccessInput) => {
      const base = accessInput((client.getQueryData(queryKey) ?? page).access);
      const saved = await call(api.pages.setAccess, {
        param: { workspaceId, pageId: page.id },
        json: { access: next(base), base },
      });
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, saved);
    },
    editsOf(page.id),
  );
}

/** Waits for the readers that someone chose before. */
export const useTrashPage = (workspaceId: string, pageId: string) =>
  useConfirmedChange(
    workspaceId,
    (id: string) => call(api.pages.trash, { param: { workspaceId, pageId: id } }),
    pageId,
    editsOf(pageId),
  );

export const useRestorePage = (workspaceId: string, pageId: string) =>
  useChange(workspaceId, () => call(api.pages.restore, { param: { workspaceId, pageId } }));

export const useRestoreRevision = (workspaceId: string, page: Page, revision: string) =>
  useChange(workspaceId, () =>
    call(api.pages.restoreRevision, {
      param: { workspaceId, pageId: page.id, revision },
      json: { baseRevision: page.revision },
    }),
  );
