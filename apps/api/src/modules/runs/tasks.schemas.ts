import { threadFile, waitReason } from "@company/shared";
import { z } from "zod";

export const assignment = z.object({
  taskId: z.uuid(),
  title: z.string(),
  text: z.string(),
  by: z.uuid(),
  for: z.uuid(),
  /** The routine that caused it. Null when a person asked for it. */
  routineId: z.uuid().nullable(),
  caller: z.uuid(),
  copy: z.boolean(),
  /** From the computer of the agent that hands over, under the names they have in this thread. */
  files: z.array(threadFile),
});

const task = z.object({ taskId: z.uuid(), agent: z.uuid(), title: z.string() });
/** An open card of a task that whoever handed it over may answer as well. */
const question = z.object({
  requestId: z.uuid(),
  questions: z.array(z.object({ question: z.string(), choices: z.array(z.string()) })),
});
export type Question = z.infer<typeof question>;
export const reports = z.object({
  done: z.array(
    task.extend({
      state: z.enum(["complete", "stopped"]),
      text: z.string(),
      /** What came with the result, under the names it has in the thread that gets it. */
      files: z.array(threadFile),
    }),
  ),
  waiting: z.array(task.extend({ reason: waitReason, questions: z.array(question) })),
});
export type Assignment = z.infer<typeof assignment>;
export type Reports = z.infer<typeof reports>;
