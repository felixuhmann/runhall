import { api } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call, fillPath } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

export const desktopQuery = (workspaceId: string, conversationId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "desktop", conversationId],
    queryFn: ({ signal }) =>
      call(api.desktops.read, { param: { workspaceId, conversationId } }, { signal }),
  });

/** Those in a thread that the caller has neither saved nor discarded. */
export const recordingsQuery = (workspaceId: string, conversationId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "recordings", conversationId],
    queryFn: ({ signal }) =>
      call(api.recordings.list, { param: { workspaceId, conversationId } }, { signal }),
  });

/** The computer this person works on with an agent. */
export const computerQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "computer", agentId],
    queryFn: ({ signal }) =>
      call(api.computers.read, { param: { workspaceId, agentId } }, { signal }),
  });

/** Where the picture of a computer comes from, and where the mouse and the keyboard go. */
export function screenAddress(workspaceId: string, conversationId: string) {
  const url = new URL(
    fillPath(api.desktops.watch.path, { workspaceId, conversationId }),
    location.href,
  );
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}
