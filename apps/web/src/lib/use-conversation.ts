import { endpoints, isUnderWay } from "@company/shared";
import type { ContinueInput, Conversation } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { call, codeOf, fillPath } from "./api.ts";
import { mergeConversation, mergeResponse } from "./ask.ts";
import { conversationQuery } from "./queries.ts";

const RETRY_MS = 2000;

export function useConversation(workspaceId: string, conversationId: string) {
  const client = useQueryClient();
  const query = useQuery(conversationQuery(workspaceId, conversationId));
  const [attempt, setAttempt] = useState(0);
  const isOpen = query.data !== undefined && isUnderWay(query.data.run.status);

  useEffect(() => {
    if (!isOpen) {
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
  }, [client, workspaceId, conversationId, isOpen, attempt]);

  return query;
}

/** Adds a message to a run, or continues it when it is paused. */
export function useSay(
  workspaceId: string,
  { id: conversationId, run }: Pick<Conversation, "id" | "run">,
) {
  const client = useQueryClient();
  // The same for every try, so that sending again adds it once.
  const [id, setId] = useState(() => crypto.randomUUID());
  return useMutation({
    mutationFn: ({ text }: Pick<ContinueInput, "text">) => {
      const target = { workspaceId, conversationId };
      return run.status === "paused" || text === null
        ? call(endpoints.continueRun, target, { id, text })
        : call(endpoints.sendMessage, target, { id, text });
    },
    onSuccess: (update) => {
      setId(crypto.randomUUID());
      const { queryKey } = conversationQuery(workspaceId, conversationId);
      client.setQueryData(queryKey, (saved) => mergeResponse(saved, update));
    },
    onError: (error) => {
      if (codeOf(error) === "already_created") {
        setId(crypto.randomUUID());
      }
    },
  });
}
