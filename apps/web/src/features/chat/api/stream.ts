import { endpoints } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { mergeConversation } from "@/features/chat/model/conversations";
import { useIsSeen } from "@/hooks/use-is-seen";
import { fillPath } from "@/lib/api/call";
import { codeOf } from "@/lib/api/refusal";
import { conversationQuery } from "./queries.ts";

const RETRY_MS = 2000;

export function useConversation(workspaceId: string, conversationId: string) {
  const client = useQueryClient();
  const query = useQuery(conversationQuery(workspaceId, conversationId));
  const [attempt, setAttempt] = useState(0);
  const isSeen = useIsSeen();
  // Teammates and routines write in a thread too, so it is followed also while nothing goes on. Each
  // run has its own stream, because a quiet one looks only every two seconds. A new stream begins with
  // the whole thread, so whoever comes back to the window has missed nothing.
  const runId = query.data?.run.id;
  // Once the thread is gone for this person, nothing is tried again. Other failures pass.
  const isGone = codeOf(query.error) === "not_found";
  const isFollowed = isSeen && !isGone && runId !== undefined;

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
  }, [client, workspaceId, conversationId, isFollowed, runId, attempt]);

  return query;
}
