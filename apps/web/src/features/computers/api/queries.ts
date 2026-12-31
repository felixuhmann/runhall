import { endpoints } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

export const desktopQuery = (workspaceId: string, conversationId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "desktop", conversationId],
    queryFn: ({ signal }) => call(endpoints.desktop, { workspaceId, conversationId }, null, signal),
  });

/** Those in a thread that the caller has neither saved nor discarded. */
export const recordingsQuery = (workspaceId: string, conversationId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "recordings", conversationId],
    queryFn: ({ signal }) =>
      call(endpoints.recordings, { workspaceId, conversationId }, null, signal),
  });

/** The computer this person works on with an agent. */
export const computerQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "computer", agentId],
    queryFn: ({ signal }) => call(endpoints.computer, { workspaceId, agentId }, null, signal),
  });
