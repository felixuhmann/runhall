import { decideInput, waitReason } from "@company/shared";
import { z } from "zod";
import { questionsOf } from "../../runs/deliver.service.ts";
import { stopTree } from "../../runs/stop.service.ts";
import { resultOfTask } from "../../runs/tasks.service.ts";
import { partOf } from "../../tools/results.text.ts";
import { works } from "../../tools/tool.ts";
import { answerTask } from "../task-answers.service.ts";

const { answers } = decideInput.options[0].shape;

/** What each action takes. A model gets one flat input, because some endpoints and tools take no other. */
const taskAction = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({
    action: z.literal("read"),
    taskId: z.uuid(),
    from: z.int().nonnegative().optional(),
  }),
  z.strictObject({ action: z.literal("answer"), questionId: z.uuid(), answers }),
  z.strictObject({ action: z.literal("stop"), taskId: z.uuid() }),
]);
const taskInput = z.object({
  action: z.enum(["list", "read", "answer", "stop"]),
  taskId: z.uuid().optional().describe("For read and stop."),
  from: z.int().nonnegative().optional().describe("For read: the character to go on from."),
  questionId: z.uuid().optional().describe("For answer."),
  answers: answers.optional().describe("For answer: one for each of its questions."),
});

export const tasks = works({
  exclusive: ({ action }) => action === "stop" || action === "answer",
  description:
    "List tasks you handed over in this thread, read a result that was cut, answer a question that a task asked, or stop a task that is no longer needed. Use taskId to read or stop. Use questionId to answer, with one answer for each of its questions. Answer only what you know, and leave the rest to the people, who see the question too. You cannot decide about an approval. A task you stop will not report back. Do not use this to wait.",
  input: taskInput,
  run: async (call, given) => {
    const { records, job } = call;
    const { data: input } = taskAction.safeParse(given);
    if (!input) {
      return "Nothing was done. list needs nothing else, read needs taskId and may have from, answer needs questionId and answers, and stop needs only taskId.";
    }
    const own = await records.tasks.from(job.conversationId);
    if (input.action === "list") {
      const asked = await questionsOf(records, own);
      return own.map(({ id, title, state, waitingFor }) => ({
        taskId: id,
        title,
        state,
        waitingFor: waitReason.nullable().parse(waitingFor),
        questions: (asked.get(id) ?? []).map(({ requestId, questions }) => ({
          questionId: requestId,
          questions,
        })),
      }));
    }
    if (input.action === "answer") {
      return answerTask(call, own, input);
    }
    const task = own.find(({ id }) => id === input.taskId);
    if (!task) {
      return "There is no task with that ID in this thread.";
    }
    if (input.action === "read") {
      return task.endedAt
        ? partOf(await resultOfTask(records, task), input.from)
        : "This task has not finished. End your answer now.";
    }
    if (!task.conversationId || task.endedAt) {
      return "This task already ended.";
    }
    await stopTree(records, task.conversationId);
    await records.tasks.report([task.id]);
    return "Stopped. This task will not report back.";
  },
});
