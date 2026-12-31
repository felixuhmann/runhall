import { api, endpoints } from "@company/shared";
import type { ActivityTarget } from "@company/shared";
import type { QueryClient } from "@tanstack/react-query";
import { withoutSeen, withoutSeenWork } from "@/features/inbox/model/inbox";
import type { Seen, SeenWork } from "@/features/inbox/model/inbox";
import { call } from "@/lib/api/call";
import { seenKey, inboxQuery, seenWorkKey } from "./queries.ts";

/**
 * Takes the news of a thread up to `through` out of the inbox, also out of a list that is still on
 * its way. With an empty `through` the next list brings them back.
 */
export function markSeen(
  client: QueryClient,
  workspaceId: string,
  conversationId: string,
  through: string,
) {
  const seen = { ...client.getQueryData<Seen>(seenKey(workspaceId)), [conversationId]: through };
  client.setQueryData<Seen>(seenKey(workspaceId), seen);
  client.setQueryData(
    inboxQuery(workspaceId).queryKey,
    (inbox) => inbox && withoutSeen(inbox, seen),
  );
}

/** What has news of its own beside threads. */
export type NewsTarget = { kind: "issue"; id: string; number: number } | ActivityTarget;
const tellSeen = (workspaceId: string, target: NewsTarget, through: number) =>
  target.kind === "issue"
    ? call(api.issues.markRead, {
        param: { workspaceId, number: String(target.number) },
        json: { through },
      })
    : call(
        endpoints.readSalesNews,
        { workspaceId },
        { about: { kind: target.kind, id: target.id }, through },
      );

/**
 * Tells the server that this person has seen the news of a target up to `through`, and takes them out
 * of the inbox at once, also out of a list that is still on its way. A list from after the answer is
 * right by itself, so a failed request only forgets what it said, unless a newer one is on its way.
 * Then the next look sends it again. What is known already is not sent.
 */
export async function markNewsSeen(
  client: QueryClient,
  workspaceId: string,
  target: NewsTarget,
  through: number,
) {
  const { id } = target;
  const { queryKey } = inboxQuery(workspaceId);
  const known = () => client.getQueryData<SeenWork>(seenWorkKey(workspaceId)) ?? {};
  const set = (position: number) =>
    client.setQueryData<SeenWork>(seenWorkKey(workspaceId), { ...known(), [id]: position });
  if (through <= (known()[id] ?? 0)) {
    return;
  }
  set(through);
  client.setQueryData(queryKey, (inbox) => inbox && withoutSeenWork(inbox, known()));
  try {
    await tellSeen(workspaceId, target, through);
  } catch (error) {
    if (known()[id] === through) {
      set(0);
    }
    throw error;
  } finally {
    await client.invalidateQueries({ queryKey });
  }
}
