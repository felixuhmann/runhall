import { z } from "zod";
import { FLAG_LENGTH } from "../../domain/limits.ts";
import { works } from "./tool.ts";

export const flagTools = {
  flag_result: works({
    offered: ({ agentId }) => agentId !== null,
    description: `Puts one line about a finished result into the inbox of the people who own this thread. Use it when work ended that nobody is watching, such as a long one, or for something they must know. Not for an ordinary answer, and not for a question: that is what ask_person is for. line says what is ready or what happened, in at most ${FLAG_LENGTH} characters. Your answer still has to say everything. Only the last line of each answer counts.`,
    input: z.object({ line: z.string().trim().min(1).max(FLAG_LENGTH) }),
    run: async ({ records, job }, { line }) => {
      const task = await records.tasks.of(job.conversationId);
      // What it finds goes back to the caller, whose thread has the owners.
      return task && !task.endedAt
        ? "Nothing was flagged, because this is a task. Say it in your answer, which goes back to the agent that asked."
        : { line };
    },
  }),
};
