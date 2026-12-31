import { api } from "@company/shared";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** Every page this person can read. */
export const pagesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "pages"],
    queryFn: ({ signal }) => call(api.pages.list, { param: { workspaceId } }, { signal }),
  });

/** Loads the list again whenever the address in the window is another one. */
export function useReloadPagesAt(workspaceId: string, pathname: string) {
  const client = useQueryClient();
  useEffect(() => {
    void client.invalidateQueries({ queryKey: pagesQuery(workspaceId).queryKey });
  }, [client, workspaceId, pathname]);
}

export const pageQuery = (workspaceId: string, pageId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "page", pageId],
    queryFn: ({ signal }) => call(api.pages.read, { param: { workspaceId, pageId } }, { signal }),
  });

export const revisionsQuery = (workspaceId: string, pageId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "revisions", pageId],
    queryFn: ({ signal }) =>
      call(api.pages.listRevisions, { param: { workspaceId, pageId } }, { signal }),
  });

export const revisionQuery = (workspaceId: string, pageId: string, revision: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "revisions", pageId, revision],
    queryFn: ({ signal }) =>
      call(api.pages.readRevision, { param: { workspaceId, pageId, revision } }, { signal }),
  });

export const trashQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "trash"],
    queryFn: ({ signal }) => call(api.pages.listTrash, { param: { workspaceId } }, { signal }),
  });
