import { answersTo } from "../runs/decisions.rules.ts";
import { carryOn } from "../runs/decisions.service.ts";
import { isPlanOut } from "../runs/hand-over.service.ts";
import { isForPerson } from "../runs/requests.schemas.ts";
import { workOf } from "../tools/tool.ts";
import type { Call } from "../tools/tool.ts";

/**
 * Only what a task asks while it works for this thread, because only then the card shows here too.
 * Needs the exclusive workspace lock, because it holds the run of another thread.
 */
export async function answerTask(
  call: Call,
  own: Array<{ conversationId: string | null }>,
  { questionId, answers: given }: { questionId: string; answers: Array<string> },
) {
  const { records, run, job, agentId: by } = call;
  const found = await records.requests.find(questionId);
  if (
    !found ||
    !own.some(({ conversationId }) => conversationId === found.conversationId) ||
    !found.threads.some(({ conversationId }) => conversationId === job.conversationId) ||
    !(await records.threads.thread(found.conversationId))
  ) {
    return "None of your tasks asks a question with that ID.";
  }
  if (found.kind !== "question") {
    return "Only a person decides about that. Nothing was changed.";
  }
  if (isForPerson(found.input)) {
    return "The question is for a person by name, so only people answer it. Nothing was changed.";
  }
  if (await isPlanOut(call)) {
    return "Nothing was answered, because the plan or key of the person stopped working. Answer again if the question is still open.";
  }
  const answered = answersTo(found, given);
  if (!answered) {
    return "Give one answer for each question, in their order. Nothing was answered.";
  }
  const { saved, told } = answered;
  const { routineId, personId } = await workOf(call);
  const waits = await records.asThreadReader(found.conversationId, async () => {
    const latest = await records.runs.hold(found.conversationId);
    if (!latest || !(await records.requests.decide(questionId, by, saved))) {
      return null;
    }
    const handOffs = run.handOffs + 1;
    const words = { by, for: personId, routineId, decision: told };
    return carryOn(records, latest, found, { ...words, handOffs });
  });
  if (waits === null) {
    return "The question is closed already, because someone answered or stopped it. Your answer was not sent.";
  }
  return waits
    ? "Answered, but the task is paused until a person continues it. Its result comes to you by itself."
    : "Answered. The task goes on, and its result comes to you by itself. End your answer.";
}
