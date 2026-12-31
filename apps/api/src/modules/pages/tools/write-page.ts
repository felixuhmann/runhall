import type { ReaderNames } from "@company/shared";
import { z } from "zod";
import type { Plan } from "../../runs/approvals.rules.ts";
import { refused } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Call } from "../../tools/tool.ts";
import {
  outcomeOf,
  plannedPage,
  savePlannedPage,
  writePage as writeAsAgent,
  writerOf,
} from "../agent-pages.service.ts";

/** Who will be able to read a page that is not there yet. */
async function namesIn(
  { members, readRoles }: Call["records"],
  { readers }: Plan,
): Promise<ReaderNames> {
  if (!readers) {
    return "everyone";
  }
  const people = (await members.list()).filter(({ userId }) => readers.readerIds.includes(userId));
  const roles = (await readRoles.all()).filter(({ id }) => readers.roleIds.includes(id));
  return { people: people.map(({ user }) => user.name), roles: roles.map(({ name }) => name) };
}

/** It signs as the agent and goes where the reader of its thread can go. */
export const writePage = writes({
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
    outcomeOf(await writeAsAgent(call.records, writerOf(call), { ...input, parentId })),
});
