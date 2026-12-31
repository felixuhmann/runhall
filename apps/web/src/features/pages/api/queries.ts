import { endpoints } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** Every page this person can read. */
export const pagesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "pages"],
    queryFn: ({ signal }) => call(endpoints.pages, { workspaceId }, null, signal),
  });

export const pageQuery = (workspaceId: string, pageId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "page", pageId],
    queryFn: ({ signal }) => call(endpoints.page, { workspaceId, pageId }, null, signal),
  });

export const revisionsQuery = (workspaceId: string, pageId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "revisions", pageId],
    queryFn: ({ signal }) => call(endpoints.pageRevisions, { workspaceId, pageId }, null, signal),
  });

export const revisionQuery = (workspaceId: string, pageId: string, revision: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "revisions", pageId, revision],
    queryFn: ({ signal }) =>
      call(endpoints.pageRevision, { workspaceId, pageId, revision }, null, signal),
  });

export const trashQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "trash"],
    queryFn: ({ signal }) => call(endpoints.trash, { workspaceId }, null, signal),
  });
