import { z } from "zod";
import { routineOf, works } from "../../tools/tool.ts";

/** Characters of the line that an agent puts into the inbox. */
export const FLAG_LENGTH = 140;

export const flagTools = {
  flag_result: works({
    description: `Puts one line about a finished result into the inbox of the people who own this thread. Use it when work ended that nobody is watching, such as a long one, or for something they must know. Not for an ordinary answer, and not for a question: that is what ask_person is for. line says what is ready or what happened, in at most ${FLAG_LENGTH} characters. Your answer still has to say everything. Only the last line of each answer counts.`,
    input: z.object({ line: z.string().trim().min(1).max(FLAG_LENGTH) }),
    run: async (call, { line }) => {
      const { records, job } = call;
      const task = await records.tasks.of(job.conversationId);
      // What it finds goes back to the caller, whose thread has the owners.
      if (task && !task.endedAt) {
        return "Nothing was flagged, because this is a task. Say it in your answer, which goes back to the agent that asked.";
      }
      // The comment there is news already, and the same result would arrive twice. What is in Trash
      // takes no comment.
      const thread = await records.runs.thread(job.conversationId);
      if (thread?.issueNumber) {
        return "Nothing was flagged, because this thread is the work on an issue. Report the result there with comment_on_issue, once. Its people hear of that.";
      }
      if (thread?.sales) {
        return `Nothing was flagged, because this thread is the work on a ${thread.sales.kind}. Report the result there with a comment of log_activity, once. Its people hear of that.`;
      }
      // Nobody waits in front of a run of a routine, so its thread joins the list, or comes back to it.
      if (await routineOf(call)) {
        await records.threads.wake(job.conversationId);
      }
      return { line };
    },
  }),
};
