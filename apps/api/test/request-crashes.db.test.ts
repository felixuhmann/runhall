import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { DecideInput } from "@company/shared";
import { beforeAll, expect, it, vi } from "vite-plus/test";
import {
  browser,
  db,
  found,
  modelServer,
  PASSWORD,
  person,
  pickModel,
  read,
  startApp,
  stored,
  unrestricted,
  untilRun,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

let owner: Person;
beforeAll(async () => {
  owner = await person("Mira");
  await noticeLostWorkersAfter(3);
});

async function asked(tool: { name: string; input: object }) {
  const workspaceId = await found(owner);
  const model = await pickModel(owner, workspaceId, "teammate");
  const target = { workspaceId, conversationId: randomUUID() };
  const agentId = randomUUID();
  await owner.ask(
    api.agents.create,
    { workspaceId, agentId },
    {
      skillIds: [],
      name: "Research",
      model,
      instructions: "Prepare the report.",
      face: "📊",
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  await owner.ask(
    api.agentTools.set,
    { workspaceId, agentId, tool: "delegate" },
    { rule: "ask", base: "on" },
  );
  const worker = await startWorkerProcess();
  const question = "Calls: " + JSON.stringify([tool]);
  await owner.ask(endpoints.ask, target, {
    files: [],
    skills: [],
    agentId,
    shared: true,
    question,
  });
  const { requests } = await untilRun(owner, target, "complete");
  await worker.end("SIGKILL");
  const requestId = requests[0]?.id ?? "";
  const decide = (input: DecideInput, who: Pick<Person, "ask"> = owner) =>
    who.ask(api.requests.decide, { workspaceId, requestId }, input);
  return { target, workspaceId, decide };
}

const countOf = async (workspaceId: string, kind: string) =>
  (await stored(workspaceId)).log.filter((it) => it.kind === kind).length;

it("keeps a question over a restart of the API and the worker", { timeout: 60_000 }, async () => {
  const questions = [{ question: "Which month?", choices: ["May", "June"] }];
  const { target, decide } = await asked({ name: "ask_person", input: { questions } });
  const later = browser(startApp());
  const { email } = owner;
  await later.send("POST", "/api/auth/sign-in/email", { email, password: PASSWORD });
  await decide({ decision: "answer", answers: ["June"] }, later);
  await startWorkerProcess();
  const { events } = await untilRun(owner, target, "complete");
  expect(events.at(-1)).toMatchObject({
    text: expect.stringContaining("Answer: June"),
  });
});

it(
  "makes an allowed call once when workers die before, during and after it",
  { timeout: 90_000 },
  async () => {
    const task = { title: "Figures", task: "Wait 100" };
    const { target, workspaceId, decide } = await asked({
      name: "delegate",
      input: { tasks: [task] },
    });
    // Nobody works while it is allowed, and the first worker dies with the effect not yet committed.
    await decide({ decision: "allow", allowance: "once" });
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN PERFORM pg_advisory_xact_lock(4800); RETURN NEW; END $$`;
      await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE UPDATE ON request FOR EACH ROW
        WHEN (NEW.result IS NOT NULL) EXECUTE FUNCTION checkpoint()`;
    });
    await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(4800)`;
        const worker = await startWorkerProcess();
        await vi.waitFor(
          async () => {
            const rows = await tx.$queryRaw<Array<{ pid: number }>>`
              SELECT pid FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`;
            expect(rows.length).toBeGreaterThan(0);
          },
          { timeout: 20_000 },
        );
        await worker.end("SIGKILL");
      },
      { timeout: 30_000 },
    );
    await unrestricted((tx) => tx.$executeRaw`DROP FUNCTION checkpoint() CASCADE`);
    expect((await stored(workspaceId)).tasks).toEqual([]);
    expect(await countOf(workspaceId, "made")).toBe(0);

    // The next one dies right after the commit, while it asks the model.
    const asking = Promise.withResolvers<void>();
    modelServer.holdNext(
      ({ messages }) => JSON.stringify(messages.at(-1)).includes("allowed call"),
      () => {
        asking.resolve();
        return Promise.withResolvers<void>().promise;
      },
    );
    const second = await startWorkerProcess();
    await asking.promise;
    await second.end("SIGKILL");
    expect(await countOf(workspaceId, "made")).toBe(1);

    await Promise.all([startWorkerProcess(), startWorkerProcess()]);
    await vi.waitFor(
      async () => {
        const thread = await read(owner, target);
        expect(thread.tasks).toMatchObject([{ state: "complete", open: false }]);
        expect(thread.run.status).toBe("complete");
      },
      { timeout: 30_000, interval: 200 },
    );
    expect((await stored(workspaceId)).tasks).toHaveLength(1);
    expect(await countOf(workspaceId, "made")).toBe(1);
    expect(await countOf(workspaceId, "decided")).toBe(1);
  },
);
