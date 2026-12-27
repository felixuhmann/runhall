import { endpoints } from "@company/shared";
import type { OrganizeInput, Thread } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { call } from "./api.ts";
import { explainOrganize } from "./messages.ts";
import { threadQuery, threadsKey } from "./queries.ts";
import { formatUntil } from "./snooze.ts";

export const nameOf = ({ title, question }: Pick<Thread, "title" | "question">) =>
  title ?? question;

/**
 * In the order of `held`, so that no row moves while someone is about to choose one. One that left
 * keeps its place without a thread, unless none is left. Those that came since stand at the end, and
 * nothing is held with null.
 */
export function inOrder<T extends { id: string }>(threads: Array<T>, held: Array<string> | null) {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  const ids = new Set([...(threads.length > 0 ? (held ?? []) : []), ...byId.keys()]);
  return [...ids].map((id) => ({ id, thread: byId.get(id) ?? null }));
}

/** Longer than other notes stay, because someone reads this one and then decides. */
const UNDO_MS = 8000;

const tellWhy = (error: Error) => {
  toast.error(explainOrganize(error));
};

async function reload(client: QueryClient, workspaceId: string, thread?: Thread) {
  if (thread) {
    client.setQueryData(threadQuery(workspaceId, thread.id).queryKey, thread);
  }
  await client.invalidateQueries({ queryKey: threadsKey(workspaceId) });
}

/**
 * Changes a thread for everyone in it. It counts as under way until the lists show the change, so
 * nobody clicks on a row that is about to move. Snoozing and settling offer Undo. A form shows
 * itself why it was refused.
 */
export function useOrganize(workspaceId: string, { isForm = false } = {}) {
  const client = useQueryClient();
  const undo = useMutation({
    mutationFn: ({ thread, before }: { thread: Thread; before: Thread["place"] }) =>
      call(
        endpoints.organize,
        { workspaceId, conversationId: thread.id },
        {
          action: "undo",
          snoozedUntil: before.kind === "snoozed" ? before.until : null,
          base: thread.revision,
        },
      ),
    onError: tellWhy,
    onSettled: (thread) => reload(client, workspaceId, thread),
  });
  return useMutation({
    mutationFn: ({ thread, change }: { thread: Thread; change: OrganizeInput }) =>
      call(endpoints.organize, { workspaceId, conversationId: thread.id }, change),
    onSuccess: (thread, { thread: { place: before }, change: { action } }) => {
      if ((action === "snooze" || action === "settle") && thread.place.kind !== "active") {
        const { place } = thread;
        toast(place.kind === "snoozed" ? `Snoozed until ${formatUntil(place.until)}` : "Settled", {
          description: nameOf(thread),
          descriptionClassName: "line-clamp-1",
          duration: UNDO_MS,
          action: {
            label: "Undo",
            onClick: () => {
              undo.mutate({ thread, before });
            },
          },
        });
      }
    },
    onError: (error) => {
      if (!isForm) {
        tellWhy(error);
      }
    },
    onSettled: (thread) => reload(client, workspaceId, thread),
  });
}
