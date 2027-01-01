import { api } from "@company/shared";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { emptyInbox, withoutSeen, withoutSeenWork } from "@/features/inbox/model/inbox";
import type { Seen, SeenWork } from "@/features/inbox/model/inbox";
import { threadsKey } from "@/features/threads/api/queries";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

export const seenKey = (workspaceId: string) => [...workspaceKey(workspaceId), "seen"];
export const seenWorkKey = (workspaceId: string) => [...workspaceKey(workspaceId), "seen-work"];

/** What waits for this person and what is new for them, also while they look at another window. */
export const inboxQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...threadsKey(workspaceId), "inbox"],
    queryFn: async ({ client, signal }) => {
      const loaded = await call(api.inbox.list, { param: { workspaceId } }, { signal });
      return withoutSeenWork(
        withoutSeen(loaded, client.getQueryData<Seen>(seenKey(workspaceId)) ?? {}),
        client.getQueryData<SeenWork>(seenWorkKey(workspaceId)) ?? {},
      );
    },
    refetchInterval: 5000,
    refetchIntervalInBackground: true,
  });

/** Reads the list as it is at that moment, for what follows a change. */
export function useLatestInbox(workspaceId: string) {
  const client = useQueryClient();
  return () => client.getQueryData(inboxQuery(workspaceId).queryKey) ?? emptyInbox;
}
