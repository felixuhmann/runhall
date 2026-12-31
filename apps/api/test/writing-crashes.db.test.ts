import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import {
  addPage,
  db,
  found,
  person,
  pickModel,
  requestsAbout,
  stored,
  unrestricted,
  untilBlocked,
  untilRun,
} from "./harness.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

/** What `count` finished calls leave. */
const after = (count: number) => ({
  written: count > 0 ? 1 : 0,
  edited: count > 1 ? ["Costs fell.", "Costs rose."] : ["Costs fell."],
  notes: count > 2 ? ["Likes tables"] : [],
  results: count,
});

it(
  "leaves all or nothing of a page or a note when the worker dies in the middle, and makes each change once",
  { timeout: 120_000 },
  async () => {
    const owner = await person("Mira");
    const workspaceId = await found(owner);
    const agent = { workspaceId, agentId: randomUUID() };
    await owner.ask(api.agents.create, agent, {
      skillIds: [],
      name: "Desk",
      face: "🧾",
      instructions: "Write reports.",
      model: await pickModel(owner, workspaceId, "follows"),
      access: { kind: "public", reads: [], edits: [] },
    });
    const { id: pageId } = await addPage(owner, workspaceId, { body: "Costs fell." });
    await noticeLostWorkersAfter(3);
    // Each call stops after its change and before its result, which one transaction saves.
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          PERFORM pg_advisory_xact_lock(4800 + (SELECT count(*)::integer FROM event
            WHERE conversation_id = NEW.conversation_id AND kind = 'result'));
          RETURN NEW;
        END $$`;
      await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON event FOR EACH ROW
        WHEN (NEW.kind = 'result') EXECUTE FUNCTION checkpoint()`;
    });
    const target = { workspaceId, conversationId: randomUUID() };
    const calls = [
      { name: "write_page", input: { title: "Report", body: "New", readers: "everyone" } },
      { name: "edit_page", input: { pageId, edits: [{ old: "fell", new: "rose" }] } },
      { name: "remember", input: { edits: [{ old: "", new: "Likes tables" }] } },
    ];
    const words = `Work ${randomUUID()}`;
    await owner.ask(endpoints.ask, target, {
      skills: [],
      agentId: agent.agentId,
      shared: true,
      files: [],
      question: `${words} Calls: ${JSON.stringify([calls])}`,
    });

    /** What the changes so far have left. */
    const state = async () => {
      const { pages, revisions, log } = await stored(workspaceId);
      const notes = await unrestricted((tx) => tx.personNote.findMany({ where: { workspaceId } }));
      return {
        written: pages.filter(({ createdBy }) => createdBy === agent.agentId).length,
        edited: revisions.filter((it) => it.pageId === pageId).map(({ body }) => body),
        notes: notes.map(({ text }) => text),
        results: log.filter(({ kind }) => kind === "result").length,
      };
    };
    for (const done of [0, 1, 2]) {
      await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(4800 + ${done}::integer)`;
          const worker = await startWorkerProcess();
          await vi.waitFor(() => untilBlocked(tx), { timeout: 20_000 });
          await worker.end("SIGKILL");
        },
        { timeout: 40_000 },
      );
      await expect(state()).resolves.toEqual(after(done));
    }
    await startWorkerProcess();
    await untilRun(owner, target, "complete");
    await expect(state()).resolves.toEqual(after(3));
    // The model was asked for the calls and for the answer, and for nothing again.
    expect(requestsAbout(words)).toHaveLength(2);
  },
);
