import { api } from "@company/shared";
import type { Conversation, OrganizeInput, ShareInput, Thread } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { conversationQuery } from "@/features/chat/api/queries";
import { call } from "@/lib/api/call";
import { threadQuery, threadsKey } from "./queries.ts";

/**
 * Makes a copy for others. `onError` hears of every failure, also of one after which the copy may
 * exist. It counts as under way until both are done.
 */
export function useShareThread(
  workspaceId: string,
  conversationId: string,
  {
    onShared,
    onError,
  }: {
    onShared: (copy: Conversation) => void | Promise<void>;
    onError: (error: Error) => void | Promise<void>;
  },
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ShareInput) =>
      call(api.threads.share, { param: { workspaceId, conversationId }, json: input }),
    onSuccess: (copy) => {
      client.setQueryData(conversationQuery(workspaceId, copy.id).queryKey, copy);
      void client.invalidateQueries({ queryKey: threadsKey(workspaceId) });
      return onShared(copy);
    },
    onError,
  });
}

interface Organized {
  thread: Thread;
  change: OrganizeInput;
}

/**
 * Changes a thread for everyone in it. It counts as under way until the lists show the change, so
 * nobody clicks on a row that is about to move. Both callbacks run before that.
 */
export function useOrganizeThread(
  workspaceId: string,
  {
    onOrganized,
    onError,
  }: {
    onOrganized?: (thread: Thread, before: Organized) => void;
    onError: (error: Error) => void;
  },
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ thread, change }: Organized) =>
      call(api.threads.organize, {
        param: { workspaceId, conversationId: thread.id },
        json: change,
      }),
    onSuccess: (thread, before) => onOrganized?.(thread, before),
    onError,
    onSettled: async (thread) => {
      if (thread) {
        client.setQueryData(threadQuery(workspaceId, thread.id).queryKey, thread);
      }
      await client.invalidateQueries({ queryKey: threadsKey(workspaceId) });
    },
  });
}
