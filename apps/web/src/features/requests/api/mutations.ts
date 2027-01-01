import { api } from "@company/shared";
import type { DecideInput, RequestCard } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { conversationQuery } from "@/features/chat/api/queries";
import { inboxQuery } from "@/features/inbox/api/queries";
import { isCounted } from "@/features/requests/model/decision";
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

/**
 * Sends what this person decided. The first decision counts, so `isLate` says that a teammate was
 * faster. `onCounted` runs when theirs counts, before the card is shown as decided.
 */
export function useDecide(
  workspaceId: string,
  card: RequestCard,
  userId: string,
  onCounted: () => void,
) {
  const client = useQueryClient();
  const { mutate, isPending, error, data, variables, reset } = useMutation({
    mutationFn: (input: DecideInput) =>
      call(api.requests.decide, { param: { workspaceId, requestId: card.id }, json: input }),
    onSuccess: (decided, sent) => {
      if (isCounted(decided, userId, sent)) {
        onCounted();
      }
      return showCard(client, workspaceId, card, decided);
    },
  });
  return {
    /** `onShown` hears of a decision that counts, once it is shown, and not when they have gone on meanwhile. */
    send: (input: DecideInput, onShown?: (decided: RequestCard) => void) => {
      mutate(input, {
        onSuccess: (decided) => {
          if (isCounted(decided, userId, input)) {
            onShown?.(decided);
          }
        },
      });
    },
    isPending,
    error,
    isLate: data !== undefined && !isCounted(data, userId, variables),
    reset,
  };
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
