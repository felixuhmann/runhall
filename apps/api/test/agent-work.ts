import { afterAll } from "vite-plus/test";
import { createRuntime } from "../src/app/create-runtime.ts";
import { enterAs } from "../src/database/gate.ts";
import { editNote } from "../src/modules/agents/notes.service.ts";
import {
  editPage,
  plannedEdit,
  plannedPage,
  writePage,
} from "../src/modules/pages/agent-pages.service.ts";
import type { Edit } from "../src/platform/text-edits.ts";
import { options, unrestricted } from "./harness.ts";
import type { Target } from "./harness.ts";

const runtime = createRuntime(options);
afterAll(() => Promise.all([runtime.database.close(), runtime.modelFetch.close()]));

/**
 * What the tools of the latest run of a thread do, without a model that calls them. A test can so
 * choose the moment, and make two calls at once.
 */
export async function agentIn({ workspaceId, conversationId }: Target) {
  const { database } = runtime;
  const reader = await database.threadReader(workspaceId, conversationId);
  const { agentId, runs } = await unrestricted((tx) =>
    tx.conversation.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId, id: conversationId } },
      select: {
        agentId: true,
        runs: { select: { id: true, forId: true }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    }),
  );
  const [run] = runs;
  if (!reader || !agentId || !run) {
    throw new Error("This is no thread with an agent.");
  }
  const writer = { reader, agentId, runId: run.id };
  type NewPage = Partial<Parameters<typeof writePage>[2]>;
  const page = (input: NewPage) => ({
    title: "Report",
    body: "Zebra costs",
    parentId: null,
    readers: "everyone" as const,
    ...input,
  });
  return {
    planPage: (input: NewPage) =>
      enterAs(database, workspaceId, reader, ({ records }) =>
        plannedPage(records, writer, page(input)),
      ),
    planEdit: (pageId: string, ...edits: Array<Edit>) =>
      enterAs(database, workspaceId, reader, ({ records }) =>
        plannedEdit(records, { pageId, edits }),
      ),
    write: (input: NewPage) =>
      enterAs(database, workspaceId, reader, ({ records }) =>
        writePage(records, writer, page(input)),
      ),
    edit: (pageId: string, ...edits: Array<Edit>) =>
      enterAs(database, workspaceId, reader, ({ records }) =>
        editPage(records, writer, { pageId, edits }),
      ),
    remember: (...edits: Array<Edit>) =>
      enterAs(database, workspaceId, reader, ({ records }) =>
        editNote(records, { agentId, userId: run.forId }, edits),
      ),
  };
}
