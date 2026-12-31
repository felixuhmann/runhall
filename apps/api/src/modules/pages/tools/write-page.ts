import type { ReaderNames } from "@company/shared";
import { z } from "zod";
import { CLEARED } from "../../agents/notes.rules.ts";
import { editNote } from "../../agents/notes.service.ts";
import type { Plan } from "../../runs/approvals.rules.ts";
import { works, writes } from "../../tools/tool.ts";
import type { Call, Outcome } from "../../tools/tool.ts";
import {
  editPage,
  plannedEdit,
  plannedPage,
  savePlannedEdit,
  savePlannedPage,
  writePage,
} from "../agent-pages.service.ts";
import type { Writer } from "../agent-pages.service.ts";
import type { Written } from "../pages.schemas.ts";
import { readerNamesOf } from "../pages.service.ts";

const edits = z.array(z.object({ old: z.string(), new: z.string() })).min(1);

const writerOf = ({ agentId, reader, run }: Call): Writer => ({ agentId, reader, runId: run.id });

const refused = (why: string) => `${why} Nothing was saved.`;
const outcomeOf = (written: Written): Outcome => ({
  output: written,
  isDone: written.page !== null,
});

/** Who will be able to read a page that is not there yet. */
async function namesIn(
  { members, readRoles }: Call["records"],
  { readers }: Plan,
): Promise<ReaderNames> {
  if (!readers) {
    return "everyone";
  }
  const people = (await members()).filter(({ userId }) => readers.readerIds.includes(userId));
  const roles = (await readRoles.all()).filter(({ id }) => readers.roleIds.includes(id));
  return { people: people.map(({ user }) => user.name), roles: roles.map(({ name }) => name) };
}

/** They sign as the agent and go where the reader of its thread can go. */
export const writingTools = {
  write_page: writes({
    setting: { title: "Write pages", about: "Creates pages under its own name." },
    description:
      "Creates a page under your name. You must choose who can open it: everyone, or the people who hold any of the roles you name. If what you write comes from restricted pages, choose the readers of those pages or fewer. body is Markdown without the title. parentId places the page below another one. Nothing from your note about a person goes on a page.",
    input: z.object({
      title: z.string(),
      body: z.string(),
      parentId: z.uuid().optional(),
      readers: z.union([z.literal("everyone"), z.object({ roles: z.array(z.string()) })]),
    }),
    card: async (call, { parentId = null, ...input }) => {
      const { records } = call;
      const plan = await plannedPage(records, writerOf(call), { ...input, parentId });
      if (plan.refusal !== undefined) {
        return refused(plan.refusal);
      }
      const { page, parent, readers } = plan;
      return {
        title: `Write the page “${page.title}”`,
        content: {
          kind: "page",
          title: page.title,
          body: page.body,
          parent: parent?.title ?? null,
          readers: await namesIn(records, { readers }),
        },
        plan: { readers },
        run: async () => outcomeOf(await savePlannedPage(records, writerOf(call), plan)),
      };
    },
    run: async (call, { parentId = null, ...input }) =>
      outcomeOf(await writePage(call.records, writerOf(call), { ...input, parentId })),
  }),
  edit_page: writes({
    setting: { title: "Change pages", about: "Changes passages of pages it has access to." },
    description:
      "Changes passages of a page. old is copied exactly from read_page and must occur once, so take a longer passage if it occurs more often. An empty old adds new as a line at the end, and an empty new removes old. All edits of one call are saved together or not at all. If the page changed and a passage is gone, nothing is saved: read it again. Nothing from your note about a person goes on a page.",
    input: z.object({ pageId: z.uuid(), edits }),
    card: async (call, input) => {
      const { records } = call;
      const plan = await plannedEdit(records, input);
      if (plan.refusal !== undefined) {
        return refused(plan.refusal);
      }
      const { row, readers } = plan;
      const { id, title } = row;
      return {
        title: `Change the page “${title}”`,
        content: {
          kind: "edits",
          page: { id, title },
          edits: input.edits,
          readers: readerNamesOf(row),
        },
        plan: { readers },
        run: async () => outcomeOf(await savePlannedEdit(records, writerOf(call), plan)),
      };
    },
    run: async (call, input) => outcomeOf(await editPage(call.records, writerOf(call), input)),
  }),
  remember: works({
    description:
      'Changes your short note about the person you work for. In a thread with several people, that is the one whose message began your current work. You get the note at the start of every conversation with them, so keep only what helps in all of them: how they want answers, their role, standing wishes. Save it when they ask you to remember something or correct how you work, without asking first. Write facts about them, such as "Jay wants short answers", not orders to yourself. Leave out what is only about this task, what a page or tool said, that something failed, and secrets. Leave old empty to add a line and new empty to remove one. Make all changes in one call. The note holds 2,000 characters.',
    input: z.object({ edits }),
    run: async (call, input) => {
      const { records, agentId, run, job, step, toolCallId } = call;
      const key = { agentId, userId: run.forId };
      await records.notes.lock(key);
      return (await records.runs.isCleared(job.conversationId, step, toolCallId))
        ? CLEARED
        : editNote(records, key, input.edits);
    },
  }),
};
