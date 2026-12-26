import { z } from "zod";
import { CLEARED } from "../../domain/remember.ts";
import { editPage, writePage } from "../agent-pages.ts";
import type { Writer } from "../agent-pages.ts";
import { editNote } from "../notes.ts";
import { writes } from "./tool.ts";
import type { Call, RunContext } from "./tool.ts";

const offered = ({ agentId }: RunContext) => agentId !== null;

const edits = z.array(z.object({ old: z.string(), new: z.string() })).min(1);

/** Only an agent is offered these tools. */
function writerOf({ agentId, reader, run }: Call): Writer {
  if (agentId === null) {
    throw new Error("Only an agent writes.");
  }
  return { agentId, reader, runId: run.id };
}

/** They sign as the agent and go where the reader of its thread can go. */
export const writingTools = {
  write_page: writes({
    offered,
    description:
      "Creates a page under your name. You must choose who can open it: everyone, or the people who hold any of the roles you name. If what you write comes from restricted pages, choose the readers of those pages or fewer. body is Markdown without the title. parentId places the page below another one.",
    input: z.object({
      title: z.string(),
      body: z.string(),
      parentId: z.uuid().optional(),
      readers: z.union([z.literal("everyone"), z.object({ roles: z.array(z.string()) })]),
    }),
    run: (call, { parentId = null, ...input }) =>
      writePage(call.records, writerOf(call), { ...input, parentId }),
  }),
  edit_page: writes({
    offered,
    description:
      "Changes passages of a page. old is copied exactly from read_page and must occur once, so take a longer passage if it occurs more often. An empty old adds new as a line at the end, and an empty new removes old. All edits of one call are saved together or not at all. If the page changed and a passage is gone, nothing is saved: read it again.",
    input: z.object({ pageId: z.uuid(), edits }),
    run: (call, input) => editPage(call.records, writerOf(call), input),
  }),
  remember: writes({
    offered,
    description:
      'Changes your short note about the person you work for. In a thread with several people, that is the one whose message began your current work. You get the note at the start of every conversation with them, so keep only what helps in all of them: how they want answers, their role, standing wishes. Save it when they ask you to remember something or correct how you work, without asking first. Write facts about them, such as "Jay wants short answers", not orders to yourself. Leave out what is only about this task, what a page or tool said, that something failed, and secrets. Leave old empty to add a line and new empty to remove one. Make all changes in one call. The note holds 2,000 characters.',
    input: z.object({ edits }),
    run: async (call, input) => {
      const { records, run, job, step, toolCallId } = call;
      const key = { agentId: writerOf(call).agentId, userId: run.forId };
      await records.notes.lock(key);
      return (await records.runs.isCleared(job.conversationId, step, toolCallId))
        ? CLEARED
        : editNote(records, key, input.edits);
    },
  }),
};
