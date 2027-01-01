import { api } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { markNewsSeen } from "./mark-seen.ts";
import type { NewsTarget } from "./mark-seen.ts";
import { inboxQuery } from "./queries.ts";

/** Says that this person has read the news of a thread. Under way until the inbox shows it. */
export function useReadThreadNews(workspaceId: string, conversationId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (through: string) =>
      call(api.threads.markRead, { param: { workspaceId, conversationId }, json: { through } }),
    onSuccess: () => client.invalidateQueries({ queryKey: inboxQuery(workspaceId).queryKey }),
  });
}

/** The same for news of an issue, a deal or a company. */
export function useReadNews(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ target, through }: { target: NewsTarget; through: number }) =>
      markNewsSeen(client, workspaceId, target, through),
  });
}

/** The same without a button, for what someone has in front of them. */
export function useMarkNewsSeen(workspaceId: string) {
  const client = useQueryClient();
  return (target: NewsTarget, through: number) =>
    markNewsSeen(client, workspaceId, target, through);
}
