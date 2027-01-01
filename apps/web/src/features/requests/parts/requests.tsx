import { use } from "react";
import type { Work } from "@/features/chat/model/messages";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { deviceAwaited, stepIn } from "@/features/requests/model/requests";
import { RequestCard } from "@/features/requests/parts/request-card";

/** The cards that these steps, or the tasks they handed over, put in front of people. */
export function Requests({ work }: { work: Array<Work> }) {
  const thread = use(TaskContext)?.conversation;
  if (!thread) {
    return null;
  }
  const steps = new Set(work.flatMap((it) => ("position" in it ? [it.position] : [])));
  return thread.requests
    .filter((card) => steps.has(stepIn(card, thread.id) ?? 0))
    .map((card) => (
      <RequestCard
        key={card.id}
        card={card}
        threadId={thread.id}
        // A task has a run of its own.
        waitsFor={
          card.conversationId === thread.id
            ? deviceAwaited(thread.run.waitsForDevice, thread.device)
            : null
        }
      />
    ));
}
