import { randomUUID } from "node:crypto";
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
  "creates and changes an issue once when the worker dies before the receipt and after it",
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
    ];
    const target = { workspaceId, conversationId: randomUUID() };
    await owner.ask(endpoints.ask, target, {
      skills: [],
      agentId,
      shared: true,
      files: [],
      question: `${words} Calls: ${JSON.stringify([calls])}`,
    });

    const state = async () => {
      const { issues } = await owner.ask(endpoints.issues, { workspaceId }, { since: null });
      const { activity } = await owner.ask(endpoints.issue, { workspaceId, number: "1" }, null);
      const { events } = await read(owner, target);
      return {
        titles: issues.map(({ title }) => title),
        changes: activity.map(({ kind }) => kind).toSorted(),
        receipts: events.filter(({ kind }) => kind === "result").length,
      };
    };
    const untouched = { titles: ["Invoice"], changes: ["created"], receipts: 0 };
    const created = { titles: ["Offer", "Invoice"], changes: ["created"], receipts: 1 };
    const changed = {
      titles: ["Offer", "Paid invoice"],
      changes: ["created", "status", "title"],
      receipts: 2,
    };
    for (const [done, left] of [untouched, created].entries()) {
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
      ({ messages }) => JSON.stringify(messages.at(-1)).includes("Changed "),
      () => {
        asking.resolve();
        return Promise.withResolvers<void>().promise;
      },
    );
    const worker = await startWorkerProcess();
    await asking.promise;
    await worker.end("SIGKILL");
    await expect(state()).resolves.toEqual(changed);
    await startWorkerProcess();
    await untilRun(owner, target, "complete");
    await expect(state()).resolves.toEqual(changed);
    // For the calls, for the answer that was lost, and for the answer again.
    expect(requestsAbout(words)).toHaveLength(3);
  },
);
