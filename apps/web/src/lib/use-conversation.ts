import { endpoints, isUnderWay } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { fillPath } from "./api.ts";
import { mergeConversation } from "./ask.ts";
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
