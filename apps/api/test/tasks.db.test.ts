import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { AskModel, CreateAgentInput } from "@company/shared";
import { beforeAll, expect, it, vi } from "vite-plus/test";
import {
  addPage,
  found,
  holdDeliveries,
  releaseDeliveries,
  unrestricted,
  untilBlocked,
  join,
  modelServer,
  person,
  pickModel,
  read,
  say,
  stop,
  stored,
  work,
  requestsAbout,
  untilRun,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";

let owner: Person;
let jay: Person;
beforeAll(async () => {
  [owner, jay] = await Promise.all([person("Mira"), person("Jay")]);
  await work();
  await work();
});

async function team() {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, jay);
  const model = await pickModel(owner, workspaceId, "teammate");
  const create = async (
    name: string,
    access: CreateAgentInput["access"] = { kind: "public", reads: [], edits: [] },
    picked: AskModel | null = model,
  ) => {
    const agentId = randomUUID();
    await owner.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      { name, access, face: "📊", instructions: "Prepare the report.", model: picked },
    );
    return agentId;
  };
  const agentId = await create("Research");
  const ask = async (question: string, shared = true, agent = agentId, who = owner) => {
    const target = { workspaceId, conversationId: randomUUID() };
    await who.ask(endpoints.ask, target, { question, agentId: agent, shared });
    return target;
  };
  return { workspaceId, agentId, ask, create };
}

const task = (taskText = "Wait 500", agentId?: string) => ({
  title: taskText.startsWith("Calls:") ? "Nested" : taskText.slice(0, 20),
  task: taskText,
  agentId,
});
const delegate = (...tasks: Array<ReturnType<typeof task>>) => ({
  name: "delegate",
  input: { tasks },
});
const calls = (...tools: Array<{ name: string; input: object }>) =>
  "Calls: " + JSON.stringify(tools);
const received = async (target: Target, n = 1, who = owner) =>
  vi.waitFor(
    async () => {
      const thread = await read(who, target);
      expect(thread.events.filter(({ kind }) => kind === "results")).toHaveLength(n);
      expect(thread.run.status).toBe("complete");
      return thread;
    },
    { timeout: 15_000, interval: 100 },
  );

it("hands over to two agents and wakes once with both answers", async () => {
  const { create, ask, workspaceId } = await team();
  const finance = await create("Finance");
  const writer = await create("Writer");
  const target = await ask(calls(delegate(task("Figures", finance), task("Outline", writer))));
  const finished = await received(target);
  expect(finished.tasks.map((it) => it.agent.name).toSorted()).toEqual(["Finance", "Writer"]);
  expect(finished.earlier).toHaveLength(1);
  expect(finished.events.at(-1)).toMatchObject({
    text: expect.stringContaining("Finance · Figures · complete"),
  });
  expect(finished.events.at(-1)).toMatchObject({
    text: expect.stringContaining("Writer · Outline · complete"),
  });
  const saved = await stored(workspaceId);
  expect(saved.runs).toHaveLength(4);
  expect(new Set(saved.runs.map((it) => it.requestId)).size).toBe(1);
  expect(
    (await owner.ask(endpoints.conversations, { workspaceId }, { agentId: writer, after: null }))
      .conversations,
  ).toEqual([]);
});

it("returns through the middle agent only after it read the last answer", async () => {
  const { ask, create } = await team();
  const middle = await create("Middle");
  const last = await create("Last");
  const target = await ask(calls(delegate(task(calls(delegate(task("Deep", last))), middle))));
  const thread = await received(target);
  expect(thread.events.at(-1)).toMatchObject({
    text: expect.stringContaining("Last · Deep · complete"),
  });
});

it("delivers a waiting sibling by name, then its result after Continue", async () => {
  const { ask, create, workspaceId } = await team();
  const legal = await create("Legal");
  const target = await ask(calls(delegate(task("Pause here", legal), task())));
  const thread = await received(target);
  const waiting = thread.tasks.find((it) => it.state === "waiting");
  expect(waiting).toMatchObject({
    reason: "model_failed",
    waitingOn: { id: legal, name: "Legal", face: "📊" },
  });
  expect(thread.events.at(-1)).toMatchObject({
    text: expect.stringContaining("Legal · Pause here (model failed)"),
  });
  await say(owner, { workspaceId, conversationId: waiting?.conversationId ?? "" }, null);
  const done = await received(target, 2);
  expect(done.events.at(-1)).toMatchObject({ text: expect.stringContaining("Continued.") });
});

it("takes messages and results that arrived during the last answer in the same run", async () => {
  const { ask } = await team();
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  modelServer.holdNext(
    ({ messages }) => messages.at(-1)?.role === "tool",
    () => {
      entered.resolve();
      return released.promise;
    },
  );
  const target = await ask(calls(delegate(task("Wait 700"))));
  try {
    await entered.promise;
    await say(jay, target, "Please include June.");
    await vi.waitFor(
      async () =>
        expect((await read(owner, target)).events.some((it) => it.kind === "results")).toBe(true),
      { timeout: 15_000 },
    );
  } finally {
    released.resolve();
  }
  const done = await received(target);
  expect(done.earlier).toHaveLength(0);
  expect(done.events.filter(({ kind }) => kind === "step")).toHaveLength(3);
  expect(
    requestsAbout("Please include June.").some(({ body }) =>
      JSON.stringify(body).includes("The task is done."),
    ),
  ).toBe(true);
});

it("limits seven tasks to five over two workers, lets another request start, then stops the whole group", async () => {
  const { ask, workspaceId } = await team();
  const first = await ask(calls(delegate(...Array.from({ length: 7 }, () => task("Wait 30000")))));
  const active = async () => {
    const { runs, tasks } = await stored(workspaceId);
    const threads = new Set(tasks.map((it) => it.conversationId));
    return runs.filter((run) => threads.has(run.conversationId) && run.status === "running").length;
  };
  await vi.waitFor(async () => expect(await active()).toBe(5), { timeout: 8000 });
  const other = await ask(calls(delegate(task("Wait 30000"))));
  await vi.waitFor(async () => expect(await active()).toBe(6), { timeout: 8000 });
  const before = await untilRun(owner, first, "complete");
  expect(before.tasks.filter((it) => it.activity?.status === "queued")).toHaveLength(2);
  const stopped = await stop(owner, first);
  expect(stopped.tasks.every((it) => it.state === "stopped" && !it.open)).toBe(true);
  expect(await active()).toBe(1);
  await stop(owner, other);
  expect((await stored(workspaceId)).runs.every((it) => it.status === "stopped")).toBe(true);
});

it("stops a row and its nested work, then reports it with the other row", async () => {
  const { ask, workspaceId } = await team();
  const target = await ask(
    calls(delegate(task(calls(delegate(task("Wait 30000")))), task("Wait 1000"))),
  );
  await vi.waitFor(async () => expect((await stored(workspaceId)).tasks).toHaveLength(3), {
    timeout: 5000,
  });
  const [nested] = (await read(owner, target)).tasks.filter((it) => it.title === "Nested");
  const row = { ...target, taskId: nested?.id ?? "" };
  await owner.ask(endpoints.stopTask, row, null);
  await owner.ask(endpoints.stopTask, row, null);
  const done = await received(target);
  expect(done.events.at(-1)).toMatchObject({ text: expect.stringContaining("Nested · stopped") });
  expect((await stored(workspaceId)).tasks.filter((it) => it.state === "stopped")).toHaveLength(2);
});

it(
  "stops after eight hand-offs, then continues and unwinds each level once",
  { timeout: 45_000 },
  async () => {
    const { ask, workspaceId, agentId, create } = await team();
    const reviewer = await create("Reviewer");
    const target = await ask(`Circle ${reviewer} ${agentId}`);
    const paused = await vi.waitFor(
      async () => {
        const { runs } = await stored(workspaceId);
        const run = runs.find((it) => it.status === "paused");
        expect(run).toMatchObject({ reason: "too_many_hand_offs", handOffs: 8 });
        return { workspaceId, conversationId: run?.conversationId ?? "" };
      },
      { timeout: 15_000, interval: 100 },
    );
    expect((await read(owner, paused)).agent?.name).toBe("Research");
    await vi.waitFor(
      async () => {
        expect((await read(owner, target)).tasks).toMatchObject([
          {
            state: "waiting",
            reason: "too_many_hand_offs",
            waitingOn: { id: agentId, name: "Research", face: "📊" },
          },
        ]);
      },
      { timeout: 15_000 },
    );
    await say(owner, paused, null);
    await received(target);
    const { tasks, log } = await stored(workspaceId);
    expect(tasks).toHaveLength(8);
    expect(log.filter((it) => it.kind === "results")).toHaveLength(8);
  },
);

it("deleting an agent tells the caller, deleting the caller ends its work", async () => {
  const { ask, workspaceId, agentId, create } = await team();
  const agent = await create("Writer");
  const target = await ask(calls(delegate(task("Wait 30000", agent))));
  await untilRun(owner, target, "complete");
  await owner.ask(endpoints.deleteAgent, { workspaceId, agentId: agent }, null);
  const done = await received(target);
  expect(done.events.at(-1)).toMatchObject({
    text: expect.stringContaining("The agent was deleted."),
  });
  const other = await create("Other");
  const second = await ask(calls(delegate(task("Wait 30000", other))));
  await untilRun(owner, second, "complete");
  await owner.ask(endpoints.deleteAgent, { workspaceId, agentId }, null);
  expect((await stored(workspaceId)).runs).toMatchObject([{ status: "stopped" }]);
});

it("signs a private hand-off as the agent and keeps both threads Only me", async () => {
  const { ask, workspaceId, create } = await team();
  const mine = await create("Mine", { kind: "private" });
  await owner.ask(endpoints.shareAgent, { workspaceId, agentId: mine }, { userIds: [jay.id] });
  const target = await ask(calls(delegate(task())), false, mine, jay);
  const done = await received(target, 1, jay);
  const child = { workspaceId, conversationId: done.tasks[0]?.conversationId ?? "" };
  expect((await read(jay, child)).events[0]).toMatchObject({ kind: "task", by: mine, for: jay.id });
  expect(
    (await stored(workspaceId)).conversations.find((it) => it.id === child.conversationId),
  ).toMatchObject({ startedBy: mine, privateTo: jay.id });
  for (const thread of [target, child]) {
    expect((await owner.call(endpoints.conversation, thread, null)).status).toBe(404);
  }
});

it("checks both readers for @ and runs the task as the agent asked", async () => {
  const { workspaceId, create, ask, agentId } = await team();
  const roleId = randomUUID();
  await owner.ask(
    endpoints.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", memberIds: [], unrestricted: false },
  );
  const finance = await create("Finance", { kind: "public", reads: [roleId], edits: [] });
  const page = async (body: string, roleIds: Array<string>) =>
    (
      await addPage(owner, workspaceId, {
        title: "Report",
        body,
        access: { kind: "selected", roleIds, readerIds: [] },
      })
    ).id;
  const payroll = await page("Zebra bonuses", [roleId]);
  const own = await page("Owner alone", []);
  const target = { workspaceId, agentId };
  const choices = async (who: Person) =>
    (await who.ask(endpoints.mentions, target, null)).map((it) => it.id);
  expect(await choices(owner)).not.toContain(finance);
  const script = calls(
    { name: "list_agents", input: {} },
    delegate(
      task(
        calls(...[payroll, own].map((pageId) => ({ name: "read_page", input: { pageId } }))),
        finance,
      ),
    ),
  );
  const denied = await untilRun(owner, await ask("Show tools. " + script), "complete");
  expect(denied.tasks).toHaveLength(0);
  expect(denied.events.at(-1)).toMatchObject({
    text: expect.stringContaining("You cannot use that agent"),
  });
  expect(denied.events.at(-1)).toMatchObject({ text: expect.not.stringContaining("Finance") });
  await owner.ask(endpoints.setAgentRoles, target, {
    reads: [roleId],
    edits: [],
    base: { reads: [], edits: [] },
  });
  expect(await choices(owner)).toContain(finance);
  expect((await jay.call(endpoints.mentions, target, null)).status).toBe(404);
  const mention = { kind: "agent" as const, id: finance };
  const input = { agentId, mention, question: "@Finance " + script, shared: false };
  const thread = { workspaceId, conversationId: randomUUID() };
  expect((await jay.call(endpoints.ask, thread, input)).status).toBe(404);
  await owner.ask(endpoints.ask, thread, input);
  const done = await received(thread);
  expect(done.events.at(-1)).toMatchObject({ text: expect.stringContaining("Zebra bonuses") });
  expect(JSON.stringify(done.events)).not.toContain("Owner alone");
  expect(done.events[0]).toMatchObject({ delegateTo: finance });
  expect(done.tasks[0]?.agent.name).toBe("Finance");
  const child = { workspaceId, conversationId: done.tasks[0]?.conversationId ?? "" };
  expect((await read(owner, child)).shared).toBe(false);
  expect((await jay.call(endpoints.conversation, child, null)).status).toBe(404);
});

it("lists, stops and reads only this thread's tasks, including from a later run", async () => {
  const { ask } = await team();
  const target = await ask("Show tools. " + calls(delegate(task("Wait 30000"))));
  const [edge] = (await untilRun(owner, target, "complete")).tasks;
  const tool = (action: string) => ({ name: "tasks", input: { action, taskId: edge?.id } });
  const other = await ask("Show tools. " + calls(tool("stop")));
  expect((await untilRun(owner, other, "complete")).events.at(-1)).toMatchObject({
    text: expect.stringContaining("no task"),
  });
  await say(owner, target, calls(tool("list"), tool("stop")));
  const done = await received(target);
  expect(done.tasks[0]?.state).toBe("stopped");
  const { run } = await say(owner, target, calls(tool("read")));
  const readBack = await untilRun(owner, target, "complete");
  expect(readBack.run.id).toBe(run.id);
  expect(readBack.events.at(-1)).toMatchObject({ text: expect.stringContaining("text") });
});

it("withholds a result when the caller lost the role while the task ran", async () => {
  const { workspaceId, agentId, ask, create } = await team();
  const roleId = randomUUID();
  await owner.ask(
    endpoints.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", memberIds: [], unrestricted: false },
  );
  const finance = await create("Finance", { kind: "public", reads: [roleId], edits: [] });
  const none = { reads: [], edits: [] };
  const role = { reads: [roleId], edits: [] };
  await owner.ask(endpoints.setAgentRoles, { workspaceId, agentId }, { ...role, base: none });
  const target = await ask(calls(delegate(task("Wait 1500", finance))));
  await untilRun(owner, target, "complete");
  await owner.ask(endpoints.setAgentRoles, { workspaceId, agentId }, { ...none, base: role });
  expect((await received(target)).events.at(-1)).toMatchObject({
    text: expect.stringContaining("no longer read"),
  });
});

it.each(["first", "last"])(
  "delivers both committed results when the %s job runs alone first",
  async (order) => {
    const { ask, workspaceId } = await team();
    await holdDeliveries();
    try {
      const target = await ask(calls(delegate(task("Wait 450"), task("Wait 800"))));
      await vi.waitFor(
        async () => {
          const { tasks } = await stored(workspaceId);
          expect(tasks.filter((it) => it.endedAt)).toHaveLength(2);
        },
        { timeout: 8000 },
      );
      const jobs = await unrestricted(
        (tx) =>
          tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT id FROM pgboss.job WHERE name='threads' AND data->>'conversationId'=${target.conversationId} ORDER BY created_on`,
      );
      expect(jobs).toHaveLength(2);
      const id = jobs.at(order === "first" ? 0 : -1)?.id;
      await unrestricted(
        (tx) => tx.$executeRaw`UPDATE pgboss.job SET start_after=now() WHERE id=${id}::uuid`,
      );
      expect((await received(target)).tasks.every((it) => !it.open)).toBe(true);
    } finally {
      await releaseDeliveries();
    }
    await vi.waitFor(
      async () => {
        const jobs = await unrestricted(
          (tx) =>
            tx.$queryRaw<
              Array<{ id: string }>
            >`SELECT id FROM pgboss.job WHERE name='threads' AND data->>'workspaceId'=${workspaceId} AND state='completed'`,
        );
        expect(jobs).toHaveLength(2);
      },
      { timeout: 8000 },
    );
    const { runs, log } = await stored(workspaceId);
    expect(runs).toHaveLength(4);
    expect(log.filter((it) => it.kind === "results")).toHaveLength(1);
  },
);

it("stops a private agent's task before taking away its share", async () => {
  const { ask, workspaceId, create } = await team();
  const privateAgent = await create("Planner", { kind: "private" });
  await owner.ask(
    endpoints.shareAgent,
    { workspaceId, agentId: privateAgent },
    { userIds: [jay.id] },
  );
  const lead = await create("Lead", { kind: "private" });
  await owner.ask(endpoints.shareAgent, { workspaceId, agentId: lead }, { userIds: [jay.id] });
  const target = await ask(calls(delegate(task("Wait 30000", privateAgent))), false, lead, jay);
  await untilRun(jay, target, "complete");
  await owner.ask(
    endpoints.stopSharingAgent,
    { workspaceId, agentId: privateAgent, userId: jay.id },
    null,
  );
  const thread = await received(target, 1, jay);
  expect(thread.tasks).toMatchObject([{ state: "stopped", conversationId: null }]);
});

it.each(["call", "delivery"])(
  "Stop waits for the middle agent's %s and leaves no job that can start work",
  async (during) => {
    const { ask, workspaceId } = await team();
    // Hold a hand-off or wake inside its transaction, before the next job is enqueued.
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock(4900); RETURN NEW; END $$`;
      if (during === "call") {
        await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON task FOR EACH ROW
        WHEN (NEW.title = 'Leaf') EXECUTE FUNCTION checkpoint()`;
      } else {
        await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON event FOR EACH ROW
        WHEN (NEW.kind = 'results') EXECUTE FUNCTION checkpoint()`;
      }
    });
    try {
      const [target, stopping] = await unrestricted(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(4900)`;
        const target = await ask(calls(delegate(task(calls(delegate(task("Leaf")))))));
        const { run } = await untilRun(owner, target, "complete");
        await untilBlocked(tx);
        // A shared reader still gets in. Stop, on the other hand, must wait for the worker.
        await unrestricted(
          (other) =>
            other.$queryRaw`SELECT id FROM workspace WHERE id = ${workspaceId}::uuid FOR SHARE NOWAIT`,
        );
        const stopping = owner.ask(endpoints.stopRun, target, { runId: run.id });
        await untilBlocked(tx, 2);
        return [target, stopping] as const;
      });
      expect((await stopping).run.status).toBe("stopped");
      const { runs, tasks } = await stored(workspaceId);
      expect(tasks).toHaveLength(2);
      expect(tasks.every((it) => it.reportedAt)).toBe(true);
      expect(runs.filter((it) => it.status === "stopped")).toHaveLength(during === "call" ? 3 : 2);
      await vi.waitFor(
        async () => {
          const active = await unrestricted(
            (tx) => tx.$queryRaw`
        SELECT id FROM pgboss.job WHERE data->>'workspaceId' = ${workspaceId} AND state <= 'active'`,
          );
          expect(active).toEqual([]);
        },
        { timeout: 15_000 },
      );
      expect((await stored(workspaceId)).runs).toEqual(runs);
      expect((await read(owner, target)).events.some((it) => it.kind === "results")).toBe(false);
    } finally {
      await unrestricted((tx) => tx.$executeRaw`DROP FUNCTION checkpoint() CASCADE`);
    }
  },
);
