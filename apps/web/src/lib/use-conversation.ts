import { endpoints, isUnderWay } from "@company/shared";
import type { SayInput, ThreadModel } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { call, codeOf, fillPath } from "./api.ts";
import { mergeConversation, mergeResponse } from "./conversations.ts";
import { conversationQuery, modelChoicesQuery } from "./queries.ts";

const RETRY_MS = 2000;

export function useConversation(workspaceId: string, conversationId: string) {
  const client = useQueryClient();
  const query = useQuery(conversationQuery(workspaceId, conversationId));
  const [attempt, setAttempt] = useState(0);
  const run = query.data?.run;
  // Each run has its own stream, which goes on while a card waits, because someone can decide in
  // another thread, and while the agent looks back, because what it learns still shows. A shared thread is followed all the time, because teammates write in it too.
  const openRunId =
    run &&
    (isUnderWay(run.status) ||
      query.data?.isLookingBack ||
      query.data?.tasks.some((it) => it.open) ||
      query.data?.requests.some((it) => it.state === "open"))
      ? run.id
      : undefined;
  // Once the thread is gone for this person, nothing is tried again. Other failures pass.
  const isGone = codeOf(query.error) === "not_found";
  const isFollowed = !isGone && (openRunId !== undefined || query.data?.shared === true);

  useEffect(() => {
    if (!isFollowed) {
      return;
    }
    const { queryKey } = conversationQuery(workspaceId, conversationId);
    const { path, output } = endpoints.conversationStream;
    const source = new EventSource(fillPath(path, { workspaceId, conversationId }));
    let retry: ReturnType<typeof setTimeout> | undefined;
    source.addEventListener("message", ({ data }: MessageEvent<string>) => {
      const update = output.parse(JSON.parse(data));
      client.setQueryData(queryKey, (saved) => mergeConversation(saved, update));
    });
    source.addEventListener("error", () => {
      // It reconnects by itself after a lost connection, but not after an error status.
      if (source.readyState === EventSource.CLOSED) {
        void client.invalidateQueries({ queryKey });
        retry = setTimeout(() => {
          setAttempt((count) => count + 1);
        }, RETRY_MS);
      }
    });
    return () => {
      source.close();
      clearTimeout(retry);
    };
  }, [client, workspaceId, conversationId, isFollowed, openRunId, attempt]);

  return query;
}

/**
 * Adds to a question that is under way, continues a paused one, or asks the next one. `model` goes
 * along when the thread takes another one. `onTaken` runs once the thread has it, or cannot have it.
 */
export function useSay(
  workspaceId: string,
  conversationId: string,
  model: ThreadModel | null,
  onTaken: () => void,
) {
  const client = useQueryClient();
  // The same for every try, so that sending again says it once.
  const id = useRef<string>(crypto.randomUUID());
  return useMutation({
    // One after the other, because each needs an ID of its own.
    scope: { id: conversationId },
    mutationFn: (words: Pick<SayInput, "text" | "files" | "skills" | "mention">) =>
      call(
        endpoints.say,
        { workspaceId, conversationId },
        { id: id.current, ...words, ...(model && { model }) },
      ),
    onSuccess: (update) => {
      id.current = crypto.randomUUID();
      const { queryKey } = conversationQuery(workspaceId, conversationId);
      client.setQueryData(queryKey, (saved) => mergeResponse(saved, update));
      onTaken();
    },
    onError: async (error) => {
      if (codeOf(error) === "already_created") {
        id.current = crypto.randomUUID();
      }
      if (["model_removed", "changed_elsewhere"].includes(codeOf(error) ?? "")) {
        onTaken();
        // The thread shows the model it has now, or none, and the picker shows what is left.
        await Promise.all(
          [conversationQuery(workspaceId, conversationId), modelChoicesQuery(workspaceId)].map(
            ({ queryKey }) => client.invalidateQueries({ queryKey }),
          ),
        );
      }
    },
  });
}
