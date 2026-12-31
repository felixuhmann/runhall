import { api } from "@company/shared";
import type { ConversationsInput, ThreadPlace } from "@company/shared";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** Whatever shows where threads stand, so that a change to one reloads all of it. */
export const threadsKey = (workspaceId: string) => [...workspaceKey(workspaceId), "threads"];

/** Those in one place with one agent, or with all. Newest activity first. */
export const conversationsQuery = (
  workspaceId: string,
  agentId: string | null,
  place: ThreadPlace,
) =>
  infiniteQueryOptions({
    queryKey: [...threadsKey(workspaceId), "list", agentId, place],
    queryFn: ({ pageParam: after, signal }) =>
      call(
        api.threads.list,
        { param: { workspaceId }, json: { agentId, place, after } },
        { signal },
      ),
    initialPageParam: null as ConversationsInput["after"],
    getNextPageParam: ({ next }) => next,
    // Rows move as things happen and as time passes, so the parts already loaded go out of date.
    refetchInterval: 5000,
  });

export const threadQuery = (workspaceId: string, conversationId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "one", conversationId],
    queryFn: ({ signal }) =>
      call(api.threads.read, { param: { workspaceId, conversationId } }, { signal }),
    refetchInterval: 5000,
  });

/** Who can own a shared thread. */
export const threadPeopleQuery = (workspaceId: string, conversationId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "people", conversationId],
    queryFn: ({ signal }) =>
      call(api.threads.listPeople, { param: { workspaceId, conversationId } }, { signal }),
  });

/**
 * What sharing a thread with this agent would show. Someone decides about exactly this, so it only
 * changes when they ask, and nothing of it is kept.
 */
export const sharePreviewQuery = (workspaceId: string, conversationId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "share-preview", conversationId, agentId],
    queryFn: ({ signal }) =>
      call(
        api.threads.previewShare,
        { param: { workspaceId, conversationId }, json: { agentId } },
        { signal },
      ),
    staleTime: Infinity,
    gcTime: 0,
  });
