import type { Blocked, Conversation, Task } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { leadsToPause } from "@/features/chat/model/task";
import { conversationQuery } from "./queries.ts";

interface Found {
  task: Task;
  /** The name of the agent that handed it over. */
  from: string;
}

/**
 * Finds the thread that a waiting task is about, any number of levels below. After a refused
 * Continue that is `blocked`, and otherwise the one that is paused. Null when this person cannot
 * open it.
 */
export function useFindPaused(
  workspaceId: string,
  caller: Conversation,
  task: Task,
  { blocked, onFound }: { blocked: Blocked | undefined; onFound: (found: Found) => void },
) {
  const client = useQueryClient();
  const findBelow = async (rows: Array<Task>, from: string): Promise<Found | null> => {
    for (const row of rows) {
      const isOnWay = blocked ? row.state === "waiting" : leadsToPause(row, task);
      if (isOnWay && row.conversationId) {
        const child: Conversation = await client.query(
          conversationQuery(workspaceId, row.conversationId),
        );
        if (blocked ? child.id === blocked.conversationId : child.run.status === "paused") {
          return { task: row, from };
        }
        const found = await findBelow(child.tasks, child.agent.name);
        if (found) {
          return found;
        }
      }
    }
    return null;
  };
  return useMutation({
    mutationFn: () => findBelow([task], caller.agent.name),
    onSuccess: (found) => {
      if (found) {
        onFound(found);
      }
    },
  });
}
