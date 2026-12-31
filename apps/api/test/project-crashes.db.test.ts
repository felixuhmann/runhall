import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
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
  "creates and changes a project once when the worker dies before the receipt and after it",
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
        instructions: "Look after projects.",
        model: await pickModel(owner, workspaceId, "follows"),
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    const projectId = randomUUID();
    const values = { summary: null, leadId: null, startOn: null, targetOn: null, companyId: null };
    await owner.ask(
      api.projects.create,
      { workspaceId },
      { id: projectId, name: "App", status: "backlog", ...values },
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
    const change = (to: object) => ({
      name: "change_project",
      input: { kind: "project", id: projectId, change: to },
    });
    const calls = [
      { name: "create_project", input: { kind: "project", name: "Web" } },
      change({ property: "status", to: "planned" }),
      // Nothing about it says that it was added before, so only the receipt does.
      change({ property: "milestone", to: { name: "Beta", due: "2027-01-08" } }),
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
      const projects = await owner.ask(api.projects.list, { workspaceId }, null);
      const pages = await owner.ask(endpoints.pages, { workspaceId }, null);
      const app = await owner.ask(api.projects.read, { workspaceId, projectId }, null);
      const { events } = await read(owner, target);
      return {
        projects: projects.map(({ name }) => name),
        homes: pages.flatMap(({ title }) => (title === "Home" ? [] : [title])).toSorted(),
        changes: app.activity.map(({ kind }) => kind),
        milestones: app.milestoneDetails.map(({ name }) => name),
        receipts: events.filter(({ kind }) => kind === "result").length,
      };
    };
    const untouched = {
      projects: ["App"],
      homes: ["App"],
      changes: ["created"],
      milestones: [],
      receipts: 0,
    };
    const both = ["App", "Web"];
    const created = { ...untouched, projects: both, homes: both, receipts: 1 };
    const changed = { ...created, changes: ["created", "status"], receipts: 2 };
    const planned = { ...changed, milestones: ["Beta"], receipts: 3 };
    for (const [done, left] of [untouched, created, changed].entries()) {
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
      ({ messages }) => JSON.stringify(messages.at(-1)).includes("milestone Beta"),
      () => {
        asking.resolve();
        return Promise.withResolvers<void>().promise;
      },
    );
    const worker = await startWorkerProcess();
    await asking.promise;
    await worker.end("SIGKILL");
    await expect(state()).resolves.toEqual(planned);
    await startWorkerProcess();
    await untilRun(owner, target, "complete");
    await expect(state()).resolves.toEqual(planned);
    // For the calls, for the answer that was lost, and for the answer again.
    expect(requestsAbout(words)).toHaveLength(3);
  },
);
