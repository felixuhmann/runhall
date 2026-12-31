import { z } from "zod";
import { works } from "../../tools/tool.ts";
import { CLEARED } from "../notes.rules.ts";
import { editNote } from "../notes.service.ts";

export const remember = works({
  description:
    'Changes your short note about the person you work for. In a thread with several people, that is the one whose message began your current work. You get the note at the start of every conversation with them, so keep only what helps in all of them: how they want answers, their role, standing wishes. Save it when they ask you to remember something or correct how you work, without asking first. Write facts about them, such as "Jay wants short answers", not orders to yourself. Leave out what is only about this task, what a page or tool said, that something failed, and secrets. Leave old empty to add a line and new empty to remove one. Make all changes in one call. The note holds 2,000 characters.',
  input: z.object({ edits: z.array(z.object({ old: z.string(), new: z.string() })).min(1) }),
  run: async (call, input) => {
    const { records, agentId, run, job, step, toolCallId } = call;
    const key = { agentId, userId: run.forId };
    await records.notes.lock(key);
    return (await records.events.isCleared(job.conversationId, step, toolCallId))
      ? CLEARED
      : editNote(records, key, input.edits);
  },
});
