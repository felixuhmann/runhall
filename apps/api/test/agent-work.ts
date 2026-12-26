import { afterAll } from "vite-plus/test";
import type { Edit } from "../src/domain/edits.ts";
import { editPage, writePage } from "../src/services/agent-pages.ts";
import { enterAs } from "../src/services/gate.ts";
import { editNote } from "../src/services/notes.ts";
import { createRuntime } from "../src/services/runtime.ts";
import { options, unrestricted } from "./harness.ts";
import type { Target } from "./harness.ts";

const runtime = createRuntime(options);
afterAll(() => Promise.all([runtime.database.close(), runtime.modelFetch.close()]));

/**
 * What a tool will do in the latest run of a thread with an agent. No tool calls these services
 * yet, so the tests enter as the worker does and call them.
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
  return {
    write: (input: Partial<Parameters<typeof writePage>[2]>) =>
      enterAs(
        database,
        workspaceId,
        reader,
        ({ records }) =>
          writePage(records, writer, {
            title: "Report",
            body: "Zebra costs",
            parentId: null,
            readers: "everyone",
            ...input,
          }),
        "shared",
      ),
    edit: (pageId: string, ...edits: Array<Edit>) =>
      enterAs(
        database,
        workspaceId,
        reader,
        ({ records }) => editPage(records, writer, { pageId, edits }),
        "shared",
      ),
    remember: (...edits: Array<Edit>) =>
      enterAs(
        database,
        workspaceId,
        reader,
        ({ records }) => editNote(records, { agentId, userId: run.forId }, edits),
        "shared",
      ),
  };
}
