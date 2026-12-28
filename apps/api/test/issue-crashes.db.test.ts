import { randomUUID } from "node:crypto";
import { inScope } from "@company/db";
import { endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import {
  addIssue,
  db,
  found,
  modelServer,
  person,
  pickModel,
  read,
  requestsAbout,
  unrestricted,
  untilBlocked,
  untilRun,
} from "./harness.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

it(
  "creates, changes and comments on an issue once in the thread of that issue when the worker dies before the receipt and after it",
  { timeout: 240_000 },
  async () => {
    const owner = await person("Mira");
    const workspaceId = await found(owner);
    const agentId = randomUUID();
    await owner.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      {
        skillIds: [],
        name: "Desk",
        face: "🧾",
        instructions: "Look after issues.",
        model: await pickModel(owner, workspaceId, "follows"),
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    await addIssue(owner, workspaceId, { title: "Invoice" });
    await noticeLostWorkersAfter(3);
    // Each call stops after its change and before its receipt.
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          PERFORM pg_advisory_xact_lock(4900 + (SELECT count(*)::integer FROM event
            WHERE conversation_id = NEW.conversation_id AND kind = 'result'));
          RETURN NEW;
        END $$`;
      await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON event FOR EACH ROW
        WHEN (NEW.kind = 'result') EXECUTE FUNCTION checkpoint()`;
    });
    const words = `Work ${randomUUID()}`;
    const calls = [
      { name: "create_issue", input: { title: "Offer" } },
      { name: "change_issue", input: { issue: "1", status: "done", title: "Paid invoice" } },
      { name: "comment_on_issue", input: { issue: "1", text: "The bank has paid." } },
    ];
    const { threads } = await owner.ask(
      endpoints.createComment,
      { workspaceId, number: "1" },
      {
        id: randomUUID(),
        parentId: null,
        body: `<agent:${agentId}> ${words} Calls: ${JSON.stringify([calls])}`,
      },
    );
    expect(threads).toHaveLength(1);
    const target = { workspaceId, conversationId: threads[0]?.id ?? "" };

    const state = async () => {
      const { issues } = await owner.ask(endpoints.issues, { workspaceId }, { since: null });
      const { activity, threads: now } = await owner.ask(
        endpoints.issue,
        { workspaceId, number: "1" },
        null,
      );
      expect(now.map(({ id }) => id)).toEqual([target.conversationId]);
      const { events } = await read(owner, target);
      return {
        titles: issues.map(({ title }) => title),
        changes: activity.map(({ kind }) => kind).toSorted(),
        said: activity.flatMap((it) =>
          it.kind === "comment" && it.by.name === "Desk" ? [it.body] : [],
        ),
        ...(await inScope(db, { userId: owner.id, workspaceId }, async (tx) => ({
          passages: await tx.passage.count({ where: { commentId: { not: null } } }),
        }))),
        news: (await owner.ask(endpoints.inbox, { workspaceId }, null)).issues.flatMap(
          ({ items }) => items.map(({ kind }) => kind),
        ),
        receipts: events.filter(({ kind }) => kind === "result").length,
      };
    };
    const nothing = { said: [], passages: 1, news: [] };
    const untouched = {
      titles: ["Invoice"],
      changes: ["comment", "created"],
      ...nothing,
      receipts: 0,
    };
    const created = { ...untouched, titles: ["Offer", "Invoice"], receipts: 1 };
    const changed = {
      ...created,
      titles: ["Offer", "Paid invoice"],
      changes: ["comment", "created", "status", "title"],
      news: ["closed"],
      receipts: 2,
    };
    const commented = {
      ...changed,
      changes: ["comment", ...changed.changes],
      said: ["The bank has paid."],
      passages: 2,
      news: ["comment", "closed"],
      receipts: 3,
    };
    for (const [done, left] of [untouched, created, changed].entries()) {
      await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(4900 + ${done}::integer)`;
          const worker = await startWorkerProcess();
          await vi.waitFor(() => untilBlocked(tx), { timeout: 20_000 });
          await worker.end("SIGKILL");
        },
        { timeout: 40_000 },
      );
      await expect(state()).resolves.toEqual(left);
    }

    // The next one dies right after the last commit, while it asks the model.
    const asking = Promise.withResolvers<void>();
    modelServer.holdNext(
      ({ messages }) => JSON.stringify(messages.at(-1)).includes("Commented "),
      () => {
        asking.resolve();
        return Promise.withResolvers<void>().promise;
      },
    );
    const worker = await startWorkerProcess();
    await asking.promise;
    await worker.end("SIGKILL");
    await expect(state()).resolves.toEqual(commented);
    await startWorkerProcess();
    await untilRun(owner, target, "complete");
    await expect(state()).resolves.toEqual(commented);
    // For the calls, for the answer that was lost, and for the answer again.
    expect(requestsAbout(words)).toHaveLength(3);
  },
);
