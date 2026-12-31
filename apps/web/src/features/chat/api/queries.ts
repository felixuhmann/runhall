import { api } from "@company/shared";
import type { Conversation } from "@company/shared";
import type { QueryClient } from "@tanstack/react-query";
import { queryOptions } from "@tanstack/react-query";
import { mergeResponse } from "@/features/chat/model/conversations";
import { call, fillPath } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** Keeps what the stream added while this request was on its way. */
export const conversationQuery = (workspaceId: string, conversationId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "conversation", conversationId],
    queryFn: async ({ client, queryKey, signal }) => {
      const params = { workspaceId, conversationId };
      const loaded = await call(api.conversations.read, { param: params }, { signal });
      return mergeResponse(client.getQueryData<Conversation>(queryKey), loaded);
    },
  });

/** Adds the answer to a change to its thread, unless the app has forgotten that meanwhile. */
export function addToThread(client: QueryClient, workspaceId: string, update: Conversation) {
  client.setQueryData(
    conversationQuery(workspaceId, update.id).queryKey,
    (saved) => saved && mergeResponse(saved, update),
  );
}

/** Never changes, because a finished step does not. */
export const stepResultsQuery = (workspaceId: string, conversationId: string, position: number) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "step", conversationId, position],
    queryFn: ({ signal }) =>
      call(
        api.conversations.readStepResults,
        { param: { workspaceId, conversationId, position: String(position) } },
        { signal },
      ),
    staleTime: Infinity,
  });

const COMMAND_POLL_MS = 2000;
/** How a command stands that its agent no longer waits for. Asks again until it has ended. */
export const commandQuery = (workspaceId: string, conversationId: string, commandId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "command", conversationId, commandId],
    queryFn: ({ signal }) =>
      call(api.commands.read, { param: { workspaceId, conversationId, commandId } }, { signal }),
    refetchInterval: ({ state }) =>
      state.data?.outcome.kind === "running" ? COMMAND_POLL_MS : false,
  });

/** Who can get a message after `@`. In an Only me thread these are only agents. */
export const mentionsQuery = (workspaceId: string, agentId: string, isShared: boolean) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "mentions", agentId, isShared],
    queryFn: async ({ signal }) => {
      const all = await call(
        api.agents.listMentions,
        { param: { workspaceId, agentId } },
        { signal },
      );
      return all.filter(({ kind }) => isShared || kind === "agent");
    },
  });

/** Where the browser downloads a file of a thread. */
export const fileAddress = (workspaceId: string, fileId: string) =>
  fillPath(api.files.download.path, { workspaceId, fileId });
