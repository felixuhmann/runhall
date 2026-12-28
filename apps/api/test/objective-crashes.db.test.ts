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
  "creates an objective, adds a project and posts an update once when the worker dies before the receipt and after it",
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
        instructions: "Look after objectives.",
        model: await pickModel(owner, workspaceId, "follows"),
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    const projectId = randomUUID();
    const objectiveId = randomUUID();
    const values = {
      status: "in_progress" as const,
      summary: null,
      leadId: null,
      startOn: null,
      targetOn: null,
      companyId: null,
    };
    await owner.ask(
      endpoints.createProject,
      { workspaceId },
      { id: projectId, name: "App", ...values },
    );
    await owner.ask(
      endpoints.createObjective,
      { workspaceId },
      { id: objectiveId, name: "Ten teams", ...values },
    );
    await noticeLostWorkersAfter(3);
    // Each call stops after its change and before its receipt.
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          PERFORM pg_advisory_xact_lock(5910 + (SELECT count(*)::integer FROM event
            WHERE conversation_id = NEW.conversation_id AND kind = 'result'));
          RETURN NEW;
        END $$`;
      await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON event FOR EACH ROW
        WHEN (NEW.kind = 'result') EXECUTE FUNCTION checkpoint()`;
    });
    const words = `Work ${randomUUID()}`;
    const calls = [
      { name: "create_project", input: { kind: "objective", name: "Trust" } },
      {
        name: "change_project",
        input: {
          kind: "objective",
          id: objectiveId,
          change: { property: "project", projectId, isServed: true },
        },
      },
      // Nothing about it says that it was posted before, so only the receipt does.
      {
        name: "post_update",
        input: { kind: "project", id: projectId, health: "at_risk", text: "The store is slow." },
      },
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
      const objectives = await owner.ask(endpoints.objectives, { workspaceId }, null);
      const pages = await owner.ask(endpoints.pages, { workspaceId }, null);
      const { projects } = await owner.ask(endpoints.objective, { workspaceId, objectiveId }, null);
      const updates = await owner.ask(endpoints.projectUpdates, { workspaceId, projectId }, null);
      const { events } = await read(owner, target);
      return {
        objectives: objectives.map(({ name }) => name),
        homes: pages.flatMap(({ title }) => (title === "Home" ? [] : [title])).toSorted(),
        projects: projects.map(({ name }) => name),
        updates: updates.map(({ body }) => body),
        receipts: events.filter(({ kind }) => kind === "result").length,
      };
    };
    const untouched = {
      objectives: ["Ten teams"],
      homes: ["App", "Ten teams"],
      projects: [],
      updates: [],
      receipts: 0,
    };
    const created = {
      ...untouched,
      objectives: ["Ten teams", "Trust"],
      homes: ["App", "Ten teams", "Trust"],
      receipts: 1,
    };
    const changed = { ...created, projects: ["App"], receipts: 2 };
    const posted = { ...changed, updates: ["The store is slow."], receipts: 3 };
    for (const [done, left] of [untouched, created, changed].entries()) {
      await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(5910 + ${done}::integer)`;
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
      ({ messages }) => JSON.stringify(messages.at(-1)).includes("Posted an update"),
      () => {
        asking.resolve();
        return Promise.withResolvers<void>().promise;
      },
    );
    const worker = await startWorkerProcess();
    await asking.promise;
    await worker.end("SIGKILL");
    await expect(state()).resolves.toEqual(posted);
    await startWorkerProcess();
    await untilRun(owner, target, "complete");
    await expect(state()).resolves.toEqual(posted);
    // For the calls, for the answer that was lost, and for the answer again.
    expect(requestsAbout(words)).toHaveLength(3);
  },
);
