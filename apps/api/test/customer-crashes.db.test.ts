import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import {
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
  "creates a contact with its company, and moves them to Trash, once when the worker dies before the receipt and after it",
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
        face: "🤝",
        instructions: "Look after customers.",
        model: await pickModel(owner, workspaceId, "follows"),
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    const companyId = randomUUID();
    const values = { website: null, about: null, ownerId: null, labelIds: [] };
    await owner.ask(
      endpoints.createCompany,
      { workspaceId },
      { id: companyId, name: "Harbor", relationship: "prospect", ...values },
    );
    await owner.ask(
      endpoints.setAgentTool,
      { workspaceId, agentId, tool: "move_to_trash" },
      { rule: "on", base: "ask" },
    );
    await noticeLostWorkersAfter(3);
    // Each call stops after its change and before its receipt.
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          PERFORM pg_advisory_xact_lock(5900 + (SELECT count(*)::integer FROM event
            WHERE conversation_id = NEW.conversation_id AND kind = 'result'));
          RETURN NEW;
        END $$`;
      await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON event FOR EACH ROW
        WHEN (NEW.kind = 'result') EXECUTE FUNCTION checkpoint()`;
    });
    const words = `Work ${randomUUID()}`;
    const calls = [
      {
        name: "create_customer",
        input: { kind: "contact", name: "Ren Ito", emails: ["ren@northstar.example"] },
      },
      // Nothing about it says that it was added before, so only the receipt does.
      {
        name: "change_customer",
        input: {
          kind: "company",
          id: companyId,
          change: { property: "web", url: "https://example.com/board", title: "Board" },
        },
      },
      { name: "move_to_trash", input: { kind: "company", id: companyId } },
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
      const companies = await owner.ask(endpoints.companies, { workspaceId }, null);
      const contacts = await owner.ask(endpoints.contacts, { workspaceId }, null);
      const trashed = await owner.ask(endpoints.trashedCustomers, { workspaceId }, null);
      const { events } = await read(owner, target);
      return {
        companies: companies.map(({ name }) => name),
        contacts: contacts.map(({ name, company }) => [name, company?.name]),
        links: await unrestricted((tx) => tx.salesLink.count({ where: { companyId } })),
        trashed: trashed.map(({ name }) => name),
        receipts: events.filter(({ kind }) => kind === "result").length,
      };
    };
    const untouched = { companies: ["Harbor"], contacts: [], links: 0, trashed: [], receipts: 0 };
    const created = {
      ...untouched,
      companies: ["Harbor", "Northstar"],
      contacts: [["Ren Ito", "Northstar"]],
      receipts: 1,
    };
    const linked = { ...created, links: 1, receipts: 2 };
    const moved = { ...linked, companies: ["Northstar"], trashed: ["Harbor"], receipts: 3 };
    for (const [done, left] of [untouched, created, linked].entries()) {
      await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(5900 + ${done}::integer)`;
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
      ({ messages }) => JSON.stringify(messages.at(-1)).includes("to Trash."),
      () => {
        asking.resolve();
        return Promise.withResolvers<void>().promise;
      },
    );
    const worker = await startWorkerProcess();
    await asking.promise;
    await worker.end("SIGKILL");
    await expect(state()).resolves.toEqual(moved);
    await startWorkerProcess();
    await untilRun(owner, target, "complete");
    await expect(state()).resolves.toEqual(moved);
    // For the calls, for the answer that was lost, and for the answer again.
    expect(requestsAbout(words)).toHaveLength(3);
  },
);
