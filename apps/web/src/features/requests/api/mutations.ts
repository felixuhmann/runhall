import { api } from "@company/shared";
import type { DecideInput, RequestCard } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { conversationQuery } from "@/features/chat/api/queries";
import { inboxQuery } from "@/features/inbox/api/queries";
import { threadsKey } from "@/features/threads/api/queries";
import { call } from "@/lib/api/call";
import { inboxRequestQuery } from "./queries.ts";

/** Shows a card as it is now everywhere it stands: in its threads, on its screen and in the inbox. */
function showCard(
  client: QueryClient,
  workspaceId: string,
  { threads }: RequestCard,
  now: RequestCard,
) {
  for (const { conversationId } of threads) {
    const { queryKey } = conversationQuery(workspaceId, conversationId);
    client.setQueryData(
      queryKey,
      (saved) =>
        saved && {
          ...saved,
          requests: saved.requests.map((it) => (it.id === now.id ? now : it)),
        },
    );
    // The run that goes on with it is news too.
    void client.invalidateQueries({ queryKey });
  }
  client.setQueryData(
    inboxRequestQuery(workspaceId, now.id).queryKey,
    (saved) => saved && { ...saved, card: now },
  );
  client.setQueryData(
    inboxQuery(workspaceId).queryKey,
    (saved) =>
      saved && { ...saved, waiting: saved.waiting.filter(({ card }) => card.id !== now.id) },
  );
  return client.invalidateQueries({ queryKey: threadsKey(workspaceId) });
}

/** `onDecided` runs before the card is shown as decided, also when a teammate was faster. */
export function useDecide(
  workspaceId: string,
  card: RequestCard,
  onDecided: (decided: RequestCard, sent: DecideInput) => void,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: DecideInput) =>
      call(api.requests.decide, { param: { workspaceId, requestId: card.id }, json: input }),
    onSuccess: (decided, sent) => {
      onDecided(decided, sent);
      return showCard(client, workspaceId, card, decided);
    },
  });
}

export function useAskAgain(workspaceId: string, card: RequestCard) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => call(api.requests.askAgain, { param: { workspaceId, requestId: card.id } }),
    onSuccess: (asked) => showCard(client, workspaceId, card, asked),
  });
}

/** Allows what the card asks for from the next run of its routine on. */
export function useAllowInRoutine(workspaceId: string, card: RequestCard) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      call(api.requests.allowInRoutine, { param: { workspaceId, requestId: card.id } }),
    onSuccess: (allowed) => showCard(client, workspaceId, card, allowed),
  });
}
