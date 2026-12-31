import { api } from "@company/shared";
import type { InboxRequest } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { mergeRequests } from "@/features/requests/model/requests";
import { threadsKey } from "@/features/threads/api/queries";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** One card, which stays after someone decided. An answer from before that never opens it again. */
export const inboxRequestQuery = (workspaceId: string, requestId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "request", requestId],
    queryFn: async ({ client, queryKey, signal }) => {
      const loaded = await call(
        api.requests.readCard,
        { param: { workspaceId, requestId } },
        { signal },
      );
      const known = client.getQueryData<InboxRequest>(queryKey);
      const [card = loaded.card] = mergeRequests(known ? [known.card] : [], [loaded.card]);
      return { ...loaded, card };
    },
    refetchInterval: 5000,
  });

/** Never changes, so that people decide about what they saw. */
export const requestContentQuery = (workspaceId: string, requestId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "request", requestId],
    queryFn: ({ signal }) =>
      call(api.requests.readContent, { param: { workspaceId, requestId } }, { signal }),
    staleTime: Infinity,
  });
