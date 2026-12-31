import type { ConversationEvent } from "./conversation.ts";
import type { Run } from "./run.ts";

/** Can follow an answer without being one of its steps. */
const later = new Set<ConversationEvent["kind"]>(["note", "decided", "learned", "undone"]);

/** The step among the events of a run that answers it. The steps before were on the way there. */
export function answerIn(
  own: Array<ConversationEvent>,
  { status, reason }: Pick<Run, "status" | "reason">,
) {
  // The last step before the limit answers with what it has.
  const isAnswered =
    status === "complete" ||
    (status === "stopped" &&
      own.some(({ kind }) => kind === "result") &&
      own.findLast(({ kind }) => !later.has(kind))?.kind === "step") ||
    reason === "too_many_steps";
  return isAnswered ? own.findLast((event) => event.kind === "step") : undefined;
}
