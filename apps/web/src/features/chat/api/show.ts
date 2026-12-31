import type { Conversation } from "@company/shared";
import type { QueryClient } from "@tanstack/react-query";
import { mergeResponse } from "@/features/chat/model/merge";
import { conversationQuery } from "./queries.ts";

/** Shows the answer to a change in its thread, also when the app has forgotten that meanwhile. */
export function showConversation(client: QueryClient, workspaceId: string, update: Conversation) {
  client.setQueryData(conversationQuery(workspaceId, update.id).queryKey, (saved) =>
    mergeResponse(saved, update),
  );
}

/** The same, unless the app has forgotten the thread meanwhile. */
export function addToThread(client: QueryClient, workspaceId: string, update: Conversation) {
  client.setQueryData(
    conversationQuery(workspaceId, update.id).queryKey,
    (saved) => saved && mergeResponse(saved, update),
  );
}
