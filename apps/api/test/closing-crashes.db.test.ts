import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import {
  addIssue,
  db,
  found,
  modelServer,
  person,
  pickModel,
  read,
  unrestricted,
  untilBlocked,
  untilRun,
} from "./harness.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

it(
  "wins a deal with one project when the worker dies before the receipt and after it",
  { timeout: 120_000 },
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
        instructions: "Look after deals.",
        model: await pickModel(owner, workspaceId, "follows"),
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    await owner.ask(
      endpoints.setAgentTool,
      { workspaceId, agentId, tool: "close_deal" },
      { rule: "on", base: "ask" },
    );
    const [companyId, dealId] = [randomUUID(), randomUUID()];
    await owner.ask(
      endpoints.createCompany,
      { workspaceId },
      {
        id: companyId,
        name: "Northstar",
        website: null,
        about: null,
        relationship: "prospect",
        ownerId: null,
        labelIds: [],
      },
    );
    const { stages } = await owner.ask(endpoints.deals, { workspaceId }, null);
    await owner.ask(
      endpoints.createDeal,
      { workspaceId },
      {
        id: dealId,
        name: "Customer portal",
        description: "One place for every board.",
        companyId,
        stageId: stages[0]!.id,
        ownerId: null,
        once: 2_400_000,
        monthly: null,
        closesOn: null,
        source: null,
        sentById: null,
        contactIds: [],
        labelIds: [],
      },
    );
    await addIssue(owner, workspaceId, { title: "Prepare the login workshop", dealId });
    await noticeLostWorkersAfter(3);
    // The call stops after its change and before its receipt.
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          PERFORM pg_advisory_xact_lock(6900);
          RETURN NEW;
        END $$`;
      await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON event FOR EACH ROW
        WHEN (NEW.kind = 'result') EXECUTE FUNCTION checkpoint()`;
    });
    const call = {
      name: "close_deal",
      input: {
        id: dealId,
        to: "won",
        project: { name: "Northstar portal" },
        followUps: [{ key: "FOR-1", then: "move" }],
      },
    };
    const target = { workspaceId, conversationId: randomUUID() };
    await owner.ask(endpoints.ask, target, {
      skills: [],
      agentId,
      shared: true,
      files: [],
      question: `Work. Calls: ${JSON.stringify([[call]])}`,
    });
    const state = async () => {
      const deal = await owner.ask(endpoints.deal, { workspaceId, dealId }, null);
      const { assignment } = await owner.ask(api.issues.read, { workspaceId, number: "1" }, null);
      return {
        state: deal.state,
        project: deal.project?.name,
        projects: (await owner.ask(endpoints.projects, { workspaceId }, null)).map(
          ({ name }) => name,
        ),
        isMoved: assignment !== null && assignment.projectId === deal.project?.id,
        lines: deal.activity.filter(({ kind }) => kind === "won").length,
      };
    };
    const open = { state: "open", project: undefined, projects: [], isMoved: false, lines: 0 };
    await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(6900)`;
        const worker = await startWorkerProcess();
        await vi.waitFor(() => untilBlocked(tx), { timeout: 20_000 });
        await worker.end("SIGKILL");
      },
      { timeout: 40_000 },
    );
    await expect(state()).resolves.toEqual(open);

    // The next one dies right after the commit, while it asks the model.
    const asking = Promise.withResolvers<void>();
    modelServer.holdNext(
      ({ messages }) => JSON.stringify(messages.at(-1)).includes("as won."),
      () => {
        asking.resolve();
        return Promise.withResolvers<void>().promise;
      },
    );
    const worker = await startWorkerProcess();
    await asking.promise;
    await worker.end("SIGKILL");
    const won = {
      state: "won",
      project: "Northstar portal",
      projects: ["Northstar portal"],
      isMoved: true,
      lines: 1,
    };
    await expect(state()).resolves.toEqual(won);
    await startWorkerProcess();
    await untilRun(owner, target, "complete");
    await expect(state()).resolves.toEqual(won);
    const { events } = await read(owner, target);
    expect(events.filter(({ kind }) => kind === "result")).toHaveLength(1);
  },
);
