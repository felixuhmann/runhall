import type { Conversation } from "@company/shared";
import { MutationCache, QueryCache, QueryClient, notifyManager } from "@tanstack/react-query";
import { forgetAccount } from "@/features/account/api/session";
import { agentsQuery } from "@/features/agents/api/queries";
import { conversationQuery } from "@/features/chat/api/queries";
import { workspaceQuery } from "@/features/workspace/api/queries";
import { meKey } from "@/lib/api/keys";
import { codeOf } from "@/lib/api/refusal";

// A button hears that its change is on its way before the next click arrives. By default it hears it
// one timeout later, so that a double click sends twice.
notifyManager.setScheduler(queueMicrotask);

/**
 * Nothing of a thread stays in memory once it or its agent is gone for this person. An open one is
 * asked for again, and then says so itself.
 */
function dropThreadsOf(client: QueryClient, workspaceId: string, goneId: string) {
  const threads = client.getQueriesData<Conversation>({
    queryKey: conversationQuery(workspaceId, "").queryKey.slice(0, -1),
  });
  for (const [queryKey, thread] of threads) {
    if (thread && [thread.id, thread.agent.id].includes(goneId)) {
      void client.resetQueries({ queryKey });
    }
  }
}

export function createClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: "always",
        retry: (count, error) => codeOf(error) === undefined && count < 2,
      },
      mutations: { networkMode: "always" },
    },
    queryCache: new QueryCache({
      onError: (error, { queryKey }) => {
        const code = codeOf(error);
        if (code === "unauthenticated") {
          void forgetAccount(client);
        }
        const [scope, id, what] = queryKey;
        if (code === "not_found" && scope === "w") {
          void client.invalidateQueries({ queryKey: meKey });
          if (what !== "workspace") {
            void client.invalidateQueries({ queryKey: workspaceQuery(String(id)).queryKey });
          }
          // Someone may have stopped sharing the agent, or deleted it.
          if (what === "agent" || what === "conversation") {
            void client.invalidateQueries({ queryKey: agentsQuery(String(id)).queryKey });
          }
          if (what === "agent" || (what === "threads" && queryKey[3] === "one")) {
            dropThreadsOf(client, String(id), String(queryKey.at(-1)));
          }
        }
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        if (codeOf(error) === "unauthenticated") {
          void forgetAccount(client);
        }
      },
    }),
  });
  return client;
}
