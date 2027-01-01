import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { CreateAgentInput, PickedModel } from "@company/shared";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { createRuntime } from "../src/app/create-runtime.ts";
import { readConversation } from "../src/modules/threads/conversations.service.ts";
import { followConversation } from "../src/modules/threads/follow.service.ts";
import {
  holdAfter,
  holdAnswer,
  options,
  addPage,
  found,
  holdDeliveries,
  releaseDeliveries,
  unrestricted,
  untilBlocked,
  join,
  jobsOf,
  modelServer,
  outcome,
  person,
  problem,
  providerModel,
  setBudget,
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
    picked: PickedModel | null = model,
  ) => {
    const agentId = randomUUID();
    await owner.ask(
      api.agents.create,
      { workspaceId, agentId },
      {
        name,
        access,
        face: "📊",
        instructions: "Prepare the report.",
        model: picked,
        skillIds: [],
      },
    );
    return agentId;
  };
  const agentId = await create("Research");
  const ask = async (question: string, shared = true, agent = agentId, who = owner) => {
    const target = { workspaceId, conversationId: randomUUID() };
    await who.ask(api.conversations.ask, target, {
      question,
      agentId: agent,
      shared,
      files: [],
      skills: [],
    });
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
    (
      await owner.ask(
        api.threads.list,
        { workspaceId },
        { agentId: writer, place: "active", after: null },
      )
    ).conversations,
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

const runtime = createRuntime(options);
afterAll(() => Promise.all([runtime.database.close(), runtime.modelFetch.close()]));

/** The first look at a thread waits for `change` once it has read the runs, before all the rest. */
function changingMeanwhile(change: () => Promise<void>): typeof runtime {
  let changed: Promise<void> | undefined;
  const inWorkspace: typeof runtime.database.inWorkspace = (scope, work, settings) =>
    runtime.database.inWorkspace(
      scope,
      (records) => {
        const thread: typeof records.threads.thread = async (id) => {
          await (changed ??= change());
          return records.threads.thread(id);
        };
        return work({ ...records, threads: { ...records.threads, thread } });
      },
      settings,
    );
  return { ...runtime, database: { ...runtime.database, inWorkspace } };
}

it("shows a step once, also when it is saved during a look", async () => {
  const { ask } = await team();
  const target = await ask(calls({ name: "search_pages", input: { query: "May" } }));
  await untilRun(owner, target, "complete");
  const words = "One more thing " + randomUUID();
  const answer = "I read your message.";
  const held = holdAfter(words, answer);
  await say(owner, target, words);
  await vi.waitFor(
    async () => {
      expect((await read(owner, target)).run.draft?.text).toBe(answer);
    },
    { timeout: 15_000, interval: 50 },
  );
  const during = changingMeanwhile(async () => {
    held.release();
    await untilRun(owner, target, "complete");
  });
  const { events, run } = await readConversation(during, owner, target);
  const steps = events.flatMap((it) => (it.kind === "step" ? [it.text] : []));
  expect([...steps, run.draft?.text].filter((text) => text === answer)).toHaveLength(1);
});

it("follows a thread, also when a task reports during a look", async () => {
  const { ask } = await team();
  const words = "Figures " + randomUUID();
  const held = holdAnswer(words, "task");
  const target = await ask(calls(delegate(task(words))), false);
  await untilRun(owner, target, "complete");
  const during = changingMeanwhile(async () => {
    held.release();
    await received(target);
  });
  const seen = [];
  const { signal } = new AbortController();
  for await (const look of followConversation(during, owner, target, { after: 0, signal })) {
    seen.push(...(look?.conversation.events.map(({ kind }) => kind) ?? []));
    if (seen.includes("results")) {
      break;
    }
  }
  expect(seen).toContain("results");
});

it("queues whoever comes later behind Stop while a shared workspace lock is held", async () => {
  const { ask, workspaceId } = await team();
  const target = await ask(calls(delegate(task("Wait forever"))));
  const { run } = await untilRun(owner, target, "complete");
  const [stopping, later] = await unrestricted(async (tx) => {
    await tx.$queryRaw`SELECT id FROM workspace WHERE id = ${workspaceId}::uuid FOR SHARE`;
    const stopping = owner.ask(api.runs.stop, target, { runId: run.id });
    await untilBlocked(tx);
    // Without a queue, these words can join the existing holder ahead of Stop.
    const later = say(jay, target, "Go on");
    await untilBlocked(tx, 2);
    return [stopping, later] as const;
  });
  expect((await stopping).run.status).toBe("stopped");
  expect((await later).tasks).toMatchObject([{ state: "stopped", open: false }]);
});

it("stops a thread and a row and deletes an agent while circles hand work on", async () => {
  const { ask, create, workspaceId, agentId } = await team();
  const reviewer = await create("Reviewer");
  const third = await create("Third");
  const [root, branch, removed] = await Promise.all([
    ask(`Circle ${reviewer} ${agentId}`),
    ask(`Circle ${reviewer} ${agentId}`),
    ask(`Circle ${third} ${reviewer}`),
  ]);
  const taskId = await vi.waitFor(
    async () => {
      const { tasks } = await stored(workspaceId);
      const callers = new Set(tasks.map((it) => it.callerConversationId));
      for (const target of [root, branch, removed]) {
        expect(callers.has(target.conversationId)).toBe(true);
      }
      return tasks.find((it) => it.callerConversationId === branch.conversationId)?.id ?? "";
    },
    { timeout: 15_000 },
  );
  await Promise.all([
    stop(owner, root),
    owner.ask(api.tasks.stop, { ...branch, taskId }, null),
    owner.ask(api.agents.delete, { workspaceId, agentId: third }, null),
  ]);
  expect((await read(owner, root)).tasks).toMatchObject([{ state: "stopped", open: false }]);
  expect((await received(branch)).tasks).toMatchObject([{ state: "stopped", open: false }]);
  expect((await received(removed)).tasks).toMatchObject([{ reason: "deleted", open: false }]);
  const { runs, tasks, log } = await stored(workspaceId);
  expect(runs.every((it) => it.status === "complete" || it.status === "stopped")).toBe(true);
  expect(tasks.every((it) => it.reportedAt)).toBe(true);
  expect(log.filter((it) => it.kind === "results")).toHaveLength(2);
});

async function pausedTask() {
  const { ask, workspaceId } = await team();
  const target = await ask(calls(delegate(task("Pause here"))));
  const row = await vi.waitFor(
    async () => {
      const [row] = (await read(owner, target)).tasks;
      expect(row?.state).toBe("waiting");
      return row;
    },
    { timeout: 15_000 },
  );
  return {
    key: { ...target, taskId: row?.id ?? "" },
    leaf: { workspaceId, conversationId: row?.conversationId ?? "" },
  };
}

it("continues once when two people press Continue on a row together", async () => {
  const { key, leaf } = await pausedTask();
  await Promise.all([owner, jay].map((actor) => actor.ask(api.tasks.continue, key, null)));
  await untilRun(owner, leaf, "complete");
  const { log } = await stored(key.workspaceId);
  expect(log.filter((it) => it.kind === "continued")).toHaveLength(1);
});

it.each(["budget_used_up", "model_removed"] as const)(
  "refuses Continue on the row as in the thread for %s, and says which thread needs a model",
  async (reason) => {
    const { key, leaf } = await pausedTask();
    const { workspaceId } = key;
    if (reason === "budget_used_up") {
      await setBudget(owner, workspaceId, { unit: "usd", amount: 0.0001 });
    } else {
      const { connectionId } = await providerModel(owner, leaf);
      await owner.ask(api.models.removeConnection, { workspaceId, connectionId }, null);
    }
    const before = await jobsOf(leaf);
    const inThread = await outcome(
      jay.call(api.conversations.say, leaf, {
        files: [],
        skills: [],
        id: randomUUID(),
        text: null,
      }),
    );
    const named = reason === "budget_used_up" ? { provider: "Scripted" } : {};
    expect(inThread).toEqual(problem(409, reason, named));
    const onRow = () => outcome(jay.call(api.tasks.continue, key, null));
    const { agent } = await read(owner, leaf);
    const blocked = { conversationId: leaf.conversationId, agent: agent.name };
    expect(await onRow()).toEqual(problem(409, reason, { ...named, blocked }));
    await unrestricted((tx) =>
      tx.run.updateMany({
        where: { conversationId: leaf.conversationId },
        data: { reason: "too_many_steps" },
      }),
    );
    // It keeps its model now, unless it has none.
    expect(await onRow()).toEqual(
      reason === "budget_used_up" ? inThread : problem(409, reason, { blocked }),
    );
    expect(await jobsOf(leaf)).toHaveLength(before.length);
    const { log } = await stored(workspaceId);
    expect(log.filter((it) => it.kind === "continued")).toEqual([]);
  },
);

it("continues what is paused two levels down from the row in the thread that handed over", async () => {
  const { ask, create } = await team();
  const middle = await create("Middle");
  const legal = await create("Legal");
  const nested = calls(delegate(task("Pause here", legal)));
  const target = await ask(calls(delegate(task(nested, middle))));
  const paused = await vi.waitFor(
    async () => {
      const [row] = (await read(jay, target)).tasks;
      expect(row).toMatchObject({
        state: "waiting",
        reason: "model_failed",
        waitingOn: { id: legal },
      });
      return row;
    },
    { timeout: 15_000, interval: 100 },
  );
  const row = { ...target, taskId: paused?.id ?? "" };
  await expect(jay.ask(api.tasks.continue, row, null)).resolves.toMatchObject({
    id: target.conversationId,
  });
  const done = await received(target);
  expect(done.events.at(-1)).toMatchObject({ text: expect.stringContaining("Continued.") });
  expect(done.events.find(({ kind }) => kind === "results")).toMatchObject({
    done: [{ taskId: row.taskId, state: "complete" }],
    waiting: [],
  });
  expect(done.tasks).toMatchObject([{ state: "complete", reason: null, waitingOn: null }]);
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
  const first = await ask(
    calls(delegate(...Array.from({ length: 7 }, () => task("Wait forever")))),
  );
  const active = async () => {
    const { runs, tasks } = await stored(workspaceId);
    const threads = new Set(tasks.map((it) => it.conversationId));
    return runs.filter((run) => threads.has(run.conversationId) && run.status === "running").length;
  };
  await vi.waitFor(async () => expect(await active()).toBe(5), { timeout: 8000 });
  const other = await ask(calls(delegate(task("Wait forever"))));
  await vi.waitFor(async () => expect(await active()).toBe(6), { timeout: 8000 });
  const before = await untilRun(owner, first, "complete");
  expect(before.tasks.filter((it) => it.activity?.status === "queued")).toHaveLength(2);
  const stopped = await stop(owner, first);
  expect(stopped.tasks.every((it) => it.state === "stopped" && !it.open)).toBe(true);
  expect(await active()).toBe(1);
  await stop(owner, other);
  expect((await stored(workspaceId)).runs.every((it) => it.status === "stopped")).toBe(true);
});

it("gives the work after a decision five places of its own", async () => {
  const { ask, workspaceId } = await team();
  const five = delegate(...Array.from({ length: 5 }, () => task("Wait forever")));
  const question = {
    name: "ask_person",
    input: { questions: [{ question: "Which month?", choices: [] }] },
  };
  const target = await ask(
    `${calls(five, question)}\nThen: ${JSON.stringify([delegate(task("Wait forever"))])}`,
  );
  const active = async () => {
    const { runs, tasks } = await stored(workspaceId);
    const threads = new Set(tasks.map((it) => it.conversationId));
    return runs.filter((run) => threads.has(run.conversationId) && run.status === "running").length;
  };
  await vi.waitFor(async () => expect(await active()).toBe(5), { timeout: 15_000 });
  const [card] = (await untilRun(owner, target, "complete")).requests;
  await owner.ask(
    api.requests.decide,
    { workspaceId, requestId: card?.id ?? "" },
    { decision: "answer", answers: ["May"] },
  );
  await vi.waitFor(async () => expect(await active()).toBe(6), { timeout: 15_000 });
  await stop(owner, target);
});

it("stops a row and its nested work, then reports it with the other row", async () => {
  const { ask, workspaceId } = await team();
  const target = await ask(
    calls(delegate(task(calls(delegate(task("Wait forever")))), task("Wait 1000"))),
  );
  await vi.waitFor(async () => expect((await stored(workspaceId)).tasks).toHaveLength(3), {
    timeout: 30_000,
  });
  const nested = (await read(owner, target)).tasks.find((it) => it.title === "Nested");
  const row = { ...target, taskId: nested?.id ?? "" };
  await owner.ask(api.tasks.stop, row, null);
  await owner.ask(api.tasks.stop, row, null);
  const done = await received(target);
  expect(done.events.at(-1)).toMatchObject({ text: expect.stringContaining("Nested · stopped") });
  expect((await stored(workspaceId)).tasks.filter((it) => it.state === "stopped")).toHaveLength(2);
});

it(
  "runs eight hand-offs and pauses the ninth, then continues and unwinds each level once",
  { timeout: 45_000 },
  async () => {
    const { ask, workspaceId, agentId, create } = await team();
    const reviewer = await create("Reviewer");
    const target = await ask(`Circle ${reviewer} ${agentId}`);
    const paused = await vi.waitFor(
      async () => {
        const { runs } = await stored(workspaceId);
        const run = runs.find((it) => it.status === "paused");
        expect(run).toMatchObject({ reason: "too_many_hand_offs", handOffs: 9 });
        return { workspaceId, conversationId: run?.conversationId ?? "" };
      },
      { timeout: 15_000, interval: 100 },
    );
    expect((await read(owner, paused)).agent?.name).toBe("Reviewer");
    await vi.waitFor(
      async () => {
        expect((await read(owner, target)).tasks).toMatchObject([
          {
            state: "waiting",
            reason: "too_many_hand_offs",
            waitingOn: { id: reviewer, name: "Reviewer", face: "📊" },
          },
        ]);
      },
      { timeout: 15_000 },
    );
    const before = await stored(workspaceId);
    expect(before.tasks).toHaveLength(9);
    expect(
      before.log.filter((it) => it.kind === "step" && it.conversationId === paused.conversationId),
    ).toHaveLength(0);
    expect(JSON.stringify(before.log.filter((it) => it.kind === "result"))).toContain(
      "eight hand-offs",
    );
    await say(owner, paused, null);
    await received(target);
    const { tasks, log } = await stored(workspaceId);
    expect(tasks).toHaveLength(9);
    expect(log.filter((it) => it.kind === "results")).toHaveLength(9);
  },
);

it("deleting an agent tells the caller, deleting the caller ends its work", async () => {
  const { ask, workspaceId, agentId, create } = await team();
  const agent = await create("Writer");
  const target = await ask(calls(delegate(task("Wait forever", agent))));
  await untilRun(owner, target, "complete");
  await owner.ask(api.agents.delete, { workspaceId, agentId: agent }, null);
  const done = await received(target);
  expect(done.events.at(-1)).toMatchObject({
    text: expect.stringContaining("The agent was deleted."),
  });
  const other = await create("Other");
  const second = await ask(calls(delegate(task("Wait forever", other))));
  await untilRun(owner, second, "complete");
  await owner.ask(api.agents.delete, { workspaceId, agentId }, null);
  expect((await stored(workspaceId)).runs).toMatchObject([{ status: "stopped" }]);
});

it("signs a private hand-off as the agent and keeps both threads Only me", async () => {
  const { ask, workspaceId, create } = await team();
  const mine = await create("Mine", { kind: "private" });
  await owner.ask(api.agents.share, { workspaceId, agentId: mine }, { userIds: [jay.id] });
  const target = await ask(calls(delegate(task())), false, mine, jay);
  const done = await received(target, 1, jay);
  const child = { workspaceId, conversationId: done.tasks[0]?.conversationId ?? "" };
  expect((await read(jay, child)).events[0]).toMatchObject({ kind: "task", by: mine, for: jay.id });
  expect(
    (await stored(workspaceId)).conversations.find((it) => it.id === child.conversationId),
  ).toMatchObject({ startedBy: mine, privateTo: jay.id });
  for (const thread of [target, child]) {
    expect((await owner.call(api.conversations.read, thread, null)).status).toBe(404);
  }
});

it("checks both readers for @ and runs the task as the agent asked", async () => {
  const { workspaceId, create, ask, agentId } = await team();
  const roleId = randomUUID();
  await owner.ask(
    api.people.saveReadRole,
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
    (await who.ask(api.agents.listMentions, target, null)).map((it) => it.id);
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
  await owner.ask(api.agents.setRoles, target, {
    reads: [roleId],
    edits: [],
    base: { reads: [], edits: [] },
  });
  expect(await choices(owner)).toContain(finance);
  expect((await jay.call(api.agents.listMentions, target, null)).status).toBe(404);
  const mention = { kind: "agent" as const, id: finance };
  const input = {
    agentId,
    mention,
    question: "@Finance " + script,
    shared: false,
    files: [],
    skills: [],
  };
  const thread = { workspaceId, conversationId: randomUUID() };
  expect((await jay.call(api.conversations.ask, thread, input)).status).toBe(404);
  await owner.ask(api.conversations.ask, thread, input);
  const done = await received(thread);
  expect(done.events.at(-1)).toMatchObject({ text: expect.stringContaining("Zebra bonuses") });
  expect(JSON.stringify(done.events)).not.toContain("Owner alone");
  expect(done.events[0]).toMatchObject({ delegateTo: finance });
  expect(done.tasks[0]?.agent.name).toBe("Finance");
  const child = { workspaceId, conversationId: done.tasks[0]?.conversationId ?? "" };
  expect((await read(owner, child)).shared).toBe(false);
  expect((await jay.call(api.conversations.read, child, null)).status).toBe(404);
});

it("lists, stops and reads only this thread's tasks, including from a later run", async () => {
  const { ask } = await team();
  const target = await ask("Show tools. " + calls(delegate(task("Wait forever"))));
  const [edge] = (await untilRun(owner, target, "complete")).tasks;
  const tool = (action: string) => ({ name: "tasks", input: { action, taskId: edge?.id } });
  const other = await ask("Show tools. " + calls(tool("stop")));
  expect((await untilRun(owner, other, "complete")).events.at(-1)).toMatchObject({
    text: expect.stringContaining("no task"),
  });
  await say(owner, target, calls(tool("list"), tool("stop")));
  const done = await untilRun(owner, target, "complete");
  expect(done.tasks).toMatchObject([{ state: "stopped", open: false }]);
  expect(done.events.some((it) => it.kind === "results")).toBe(false);
  const { run } = await say(owner, target, calls(tool("read")));
  const readBack = await untilRun(owner, target, "complete");
  expect(readBack.run.id).toBe(run.id);
  expect(readBack.events.at(-1)).toMatchObject({ text: expect.stringContaining("text") });
});

it("withholds a result when the caller lost the role while the task ran", async () => {
  const { workspaceId, agentId, ask, create } = await team();
  const roleId = randomUUID();
  await owner.ask(
    api.people.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", memberIds: [], unrestricted: false },
  );
  const finance = await create("Finance", { kind: "public", reads: [roleId], edits: [] });
  const none = { reads: [], edits: [] };
  const role = { reads: [roleId], edits: [] };
  await owner.ask(api.agents.setRoles, { workspaceId, agentId }, { ...role, base: none });
  const words = randomUUID();
  const held = holdAnswer(words, "task");
  const target = await ask(calls(delegate(task(words, finance))));
  await untilRun(owner, target, "complete");
  await owner.ask(api.agents.setRoles, { workspaceId, agentId }, { ...none, base: role });
  held.release();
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
  await owner.ask(api.agents.share, { workspaceId, agentId: privateAgent }, { userIds: [jay.id] });
  const lead = await create("Lead", { kind: "private" });
  await owner.ask(api.agents.share, { workspaceId, agentId: lead }, { userIds: [jay.id] });
  const target = await ask(calls(delegate(task("Wait forever", privateAgent))), false, lead, jay);
  await untilRun(jay, target, "complete");
  await owner.ask(
    api.agents.stopSharing,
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
        const stopping = owner.ask(api.runs.stop, target, { runId: run.id });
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

it("keeps the original request, answer and hand-off count across follow-ups before delivery", async () => {
  const { ask, workspaceId } = await team();
  await holdDeliveries();
  let target: Target;
  try {
    target = await ask(
      calls(delegate(task("First"), task("Second"), task("Third"), task("Fourth"))),
    );
    await untilRun(owner, target, "complete");
    const child = await vi.waitFor(
      async () => {
        const { tasks } = await stored(workspaceId);
        expect(tasks.filter((it) => it.state === "complete")).toHaveLength(4);
        return { workspaceId, conversationId: tasks[0]?.conversationId ?? "" };
      },
      { timeout: 10_000 },
    );
    await say(jay, target, "Another question");
    await untilRun(jay, target, "complete");
    await say(jay, child, "Add a later answer");
    await untilRun(jay, child, "complete");
  } finally {
    await releaseDeliveries();
  }
  const done = await received(target);
  const { runs, log } = await stored(workspaceId);
  const root = runs.filter((it) => it.conversationId === target.conversationId);
  expect(root).toHaveLength(3);
  const first = root.find((it) => it.id === done.earlier[0]?.id);
  expect(root.find((it) => it.id === done.earlier[1]?.id)?.requestId).not.toBe(first?.requestId);
  expect(root.find((it) => it.id === done.run.id)).toMatchObject({
    requestId: first?.requestId,
    forId: owner.id,
    handOffs: 1,
  });
  expect(log.filter((it) => it.kind === "results")).toMatchObject([
    {
      content: { done: Array.from({ length: 4 }, () => ({ text: "The task is done." })) },
    },
  ]);
});

it("never delivers the middle agent's receipt in place of its answer", async () => {
  const { ask, workspaceId } = await team();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  modelServer.holdNext(
    ({ messages }) =>
      String(messages[1]?.content).startsWith("Task ") && messages.at(-1)?.role === "tool",
    () => {
      entered.resolve();
      return release.promise;
    },
  );
  await holdDeliveries();
  let target: Target;
  try {
    target = await ask(calls(delegate(task(calls(delegate(task("Wait 0")))))));
    await entered.promise;
    await vi.waitFor(
      async () =>
        expect((await stored(workspaceId)).tasks.filter((it) => it.endedAt)).toHaveLength(1),
      { timeout: 10_000 },
    );
    release.resolve();
    const [middle] = (await read(owner, target)).tasks;
    await untilRun(
      owner,
      { workspaceId, conversationId: middle?.conversationId ?? "" },
      "complete",
    );
    const saved = await stored(workspaceId);
    expect(saved.tasks.find((it) => it.id === middle?.id)).toMatchObject({
      state: "working",
      endedAt: null,
    });
    expect(saved.log.filter((it) => it.kind === "results")).toEqual([]);
  } finally {
    release.resolve();
    await releaseDeliveries();
  }
  const done = await received(target);
  expect(done.events.at(-1)).toMatchObject({
    text: expect.stringContaining("I used the reports. Note from Runhall"),
  });
  const { log, runs } = await stored(workspaceId);
  expect(log.filter((it) => it.kind === "results")).toHaveLength(2);
  expect(runs.find((it) => it.id === done.run.id)?.handOffs).toBe(2);
});

it("Stop reaches a middle agent before its call even with deliveries held", async () => {
  const { ask, workspaceId } = await team();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  modelServer.holdNext(
    ({ messages }) => String(messages[1]?.content).startsWith("Task "),
    () => {
      entered.resolve();
      return release.promise;
    },
  );
  await holdDeliveries();
  let target: Target;
  try {
    target = await ask(calls(delegate(task(calls(delegate(task("Leaf")))))));
    await entered.promise;
    await untilRun(owner, target, "complete");
    await stop(owner, target);
    const { tasks, runs } = await stored(workspaceId);
    expect(tasks).toMatchObject([{ state: "stopped" }]);
    expect(runs.map((it) => it.status)).toEqual(["stopped", "stopped"]);
  } finally {
    release.resolve();
    await releaseDeliveries();
  }
  await vi.waitFor(
    async () => {
      const active = await unrestricted(
        (tx) =>
          tx.$queryRaw`SELECT id FROM pgboss.job WHERE data->>'workspaceId'=${workspaceId} AND state <= 'active'`,
      );
      expect(active).toEqual([]);
    },
    { timeout: 10_000 },
  );
  expect((await stored(workspaceId)).tasks).toHaveLength(1);
  expect((await read(owner, target)).events.some((it) => it.kind === "results")).toBe(false);
});

it("reports stopped when Stop is pressed inside a finished caller with open children", async () => {
  const { ask, workspaceId } = await team();
  const target = await ask(calls(delegate(task(calls(delegate(task("Wait forever")))))));
  const [middle] = (await untilRun(owner, target, "complete")).tasks;
  const child = { workspaceId, conversationId: middle?.conversationId ?? "" };
  await untilRun(owner, child, "complete");
  await stop(owner, child);
  const done = await received(target);
  expect(done.tasks).toMatchObject([{ state: "stopped", open: false }]);
  expect((await stored(workspaceId)).tasks.map((it) => it.state)).toEqual(["stopped", "stopped"]);
});

it("delivers the finished sibling when the agent drops its last working task", async () => {
  const { ask, workspaceId } = await team();
  const target = await ask(calls(delegate(task("Finished"), task("Wait forever"))));
  const working = await vi.waitFor(
    async () => {
      const { tasks } = await stored(workspaceId);
      expect(tasks.filter((it) => it.endedAt)).toHaveLength(1);
      return tasks.find((it) => !it.endedAt);
    },
    { timeout: 10_000 },
  );
  const before = await untilRun(owner, target, "complete");
  expect(before.events.some((it) => it.kind === "results")).toBe(false);
  await say(
    owner,
    target,
    calls({ name: "tasks", input: { action: "stop", taskId: working?.id } }),
  );
  const done = await received(target);
  expect(done.tasks.every((it) => !it.open)).toBe(true);
  expect((await stored(workspaceId)).log.filter((it) => it.kind === "results")).toMatchObject([
    { content: { done: [{ title: "Finished" }] } },
  ]);
});

async function untilDelivered(target: Target) {
  await vi.waitFor(
    async () => {
      const jobs = await unrestricted(
        (tx) =>
          tx.$queryRaw`SELECT id FROM pgboss.job WHERE data->>'conversationId'=${target.conversationId} AND name='threads' AND state='completed'`,
      );
      expect(jobs).toHaveLength(1);
    },
    { timeout: 10_000 },
  );
}

it.each(["step", "result"])(
  "does not execute saved calls after a different worker has taken the claim at %s",
  async (at) => {
    const { ask, workspaceId } = await team();
    // Give the run its next claim exactly when its step or first receipt commits.
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION takeover() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN UPDATE run SET claim=claim+1 WHERE workspace_id=NEW.workspace_id AND id=NEW.run_id; RETURN NEW; END $$`;
      if (at === "step") {
        await tx.$executeRaw`CREATE TRIGGER takeover AFTER INSERT ON event FOR EACH ROW WHEN (NEW.kind='step') EXECUTE FUNCTION takeover()`;
      } else {
        await tx.$executeRaw`CREATE TRIGGER takeover AFTER INSERT ON event FOR EACH ROW WHEN (NEW.kind='result') EXECUTE FUNCTION takeover()`;
      }
    });
    try {
      const target = await ask(calls(delegate(task("Wait 0")), delegate(task("Never started"))));
      await vi.waitFor(
        async () => expect(await jobsOf(target)).toMatchObject([{ state: "completed" }]),
        { timeout: 10_000 },
      );
      if (at === "result") {
        // The first task has finished, but delivery must leave it for the missing sibling.
        await untilDelivered(target);
      }
      const { runs, log, tasks } = await stored(workspaceId);
      expect(tasks).toHaveLength(at === "step" ? 0 : 1);
      expect(tasks.every((it) => it.reportedAt === null)).toBe(true);
      expect(runs.find((it) => it.conversationId === target.conversationId)).toMatchObject({
        claim: 2,
        status: "running",
      });
      expect(
        log.filter((it) => it.conversationId === target.conversationId).map((it) => it.kind),
      ).toEqual(at === "step" ? ["question", "step"] : ["question", "step", "result"]);
      await stop(owner, target);
    } finally {
      await unrestricted((tx) => tx.$executeRaw`DROP FUNCTION takeover() CASCADE`);
    }
  },
);

it("waits for the last working sibling even after the first delivery job has run", async () => {
  const { ask, workspaceId } = await team();
  const slow = Promise.withResolvers<void>();
  modelServer.holdNext(
    ({ messages }) => String(messages[1]?.content).startsWith('Task "Slow"'),
    () => slow.promise,
  );
  const target = await ask(calls(delegate(task("Wait 0"), task("Slow"))));
  try {
    await untilDelivered(target);
    const { log, tasks } = await stored(workspaceId);
    expect(log.some((it) => it.kind === "results")).toBe(false);
    expect(tasks.every((it) => !it.reportedAt)).toBe(true);
  } finally {
    slow.resolve();
  }
  const done = await received(target);
  expect(done.tasks.every((it) => it.state === "complete" && !it.open)).toBe(true);
});

it("explains refusals, pauses and accepted work without promising a result for a refusal", async () => {
  const { ask, create } = await team();
  const missing = randomUUID();
  const withoutModel = await create("Planner", { kind: "public", reads: [], edits: [] }, null);
  const declined = await ask("Show tools. " + calls(delegate(task("Figures", missing))));
  const refusal = await untilRun(owner, declined, "complete");
  expect(refusal.tasks).toEqual([]);
  expect(refusal.events.at(-1)).toMatchObject({
    text: expect.stringContaining("Nothing was handed over"),
  });
  expect(JSON.stringify(refusal.events)).not.toContain("Runhall will bring");
  const mixed = await ask(
    "Show tools. " +
      calls(
        delegate(task("Figures", missing), task("Outline", withoutModel), task("Wait forever")),
      ),
  );
  const result = await untilRun(owner, mixed, "complete");
  for (const phrase of [
    missing,
    "Figures",
    "Planner",
    "no model",
    "Outline",
    "Research",
    "Runhall will bring",
  ]) {
    expect(result.events.at(-1)).toMatchObject({ text: expect.stringContaining(phrase) });
  }
  expect(result.tasks).toHaveLength(2);
  await stop(owner, mixed);
});

it("requires a task ID for read and stop", async () => {
  const { ask } = await team();
  const target = await ask(
    "Missing IDs. " +
      calls(
        { name: "tasks", input: { action: "read" } },
        { name: "tasks", input: { action: "stop" } },
      ),
  );
  await untilRun(owner, target, "complete");
  expect(pairsIn("Missing IDs.")).toMatchObject([
    { content: expect.stringContaining("taskId") },
    { content: expect.stringContaining("taskId") },
  ]);
});

it("rejects all eleven tasks in one call and leaves no unpaired call", async () => {
  const { ask } = await team();
  const target = await ask(
    "Show tools. " + calls(delegate(...Array.from({ length: 11 }, () => task("Too many")))),
  );
  const done = await untilRun(owner, target, "complete");
  expect(done.tasks).toEqual([]);
  expect(pairsIn("Too many")).toHaveLength(1);
});

it("each use of the same provider call ID has its own effect and receipt", async () => {
  const { ask, workspaceId } = await team();
  let target: Target;
  await holdDeliveries();
  try {
    target = await ask("Reuse IDs. " + calls(delegate(task("First"))));
    const first = await untilRun(owner, target, "complete");
    expect(first.tasks.map((it) => it.title)).toEqual(["First", "Second"]);
  } finally {
    await releaseDeliveries();
  }
  await received(target);
  await say(owner, target, "Reuse IDs. " + calls(delegate(task("Third"))));
  await received(target, 2);
  const { log, tasks } = await stored(workspaceId);
  expect(tasks.map((it) => it.title)).toEqual(["First", "Second", "Third"]);
  expect(pairsIn("Reuse IDs.")).toMatchObject(
    tasks.map(({ id }) => ({ content: expect.stringContaining(id) })),
  );
  expect(log.filter((it) => it.kind === "result")).toMatchObject(
    tasks.map(({ step, id }) => ({
      content: { step, toolCallId: "reused", output: expect.stringContaining(id) },
    })),
  );
});

it("offers only people who can read the agent's shared threads", async () => {
  const { workspaceId, create } = await team();
  const roleId = randomUUID();
  await owner.ask(
    api.people.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", memberIds: [], unrestricted: false },
  );
  const agentId = await create("Finance", { kind: "public", reads: [roleId], edits: [] });
  const people = async (id: string) =>
    (await owner.ask(api.agents.listMentions, { workspaceId, agentId: id }, null))
      .filter((it) => it.kind === "person")
      .map((it) => it.id);
  expect(await people(agentId)).not.toContain(jay.id);
  await owner.ask(
    api.people.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", memberIds: [jay.id], unrestricted: false },
  );
  expect(await people(agentId)).toContain(jay.id);
  expect(await people(await create("Private", { kind: "private" }))).toEqual([]);
});

/** What the endpoint saw, including results the SDK supplied itself. */
function pairsIn(text: string) {
  const request = z.object({
    messages: z.array(
      z.object({
        role: z.string(),
        tool_calls: z.array(z.object({ id: z.string() })).optional(),
        tool_call_id: z.string().optional(),
        content: z.unknown(),
      }),
    ),
  });
  const { messages } = request.parse(requestsAbout(text).at(-1)?.body);
  const calls = messages.flatMap((it) => it.tool_calls?.map((call) => call.id) ?? []);
  const replies = messages.filter((it) => it.role === "tool");
  expect(replies.map((it) => it.tool_call_id)).toEqual(calls);
  return replies;
}

it("pairs a cancelled second call with its step when someone writes after Stop", async () => {
  const { ask, workspaceId } = await team();
  const [target, stopping] = await unrestricted(async (tx) => {
    await tx.$executeRaw`LOCK TABLE task IN SHARE MODE`;
    const target = await ask(
      calls(delegate(task("Wait forever")), delegate(task("Never started"))),
    );
    await untilBlocked(tx);
    const stopping = stop(owner, target);
    await untilBlocked(tx, 2);
    return [target, stopping] as const;
  });
  await stopping;
  const { tasks, log } = await stored(workspaceId);
  expect(tasks).toMatchObject([{ state: "stopped" }]);
  expect(log.filter((it) => it.kind === "result")).toHaveLength(1);
  await say(owner, target, "What happened after Stop?");
  await untilRun(owner, target, "complete");
  expect(pairsIn("What happened after Stop?")).toMatchObject([
    { content: expect.stringContaining("Handed over") },
    { content: expect.stringContaining("Stopped before this ran") },
  ]);
});

it("keeps a valid history when a summary replaces the first hand-off", async () => {
  const { ask, workspaceId, create } = await team();
  const model = await pickModel(owner, workspaceId, "teammate", { contextWindow: 2000 });
  const agentId = await create("Small", { kind: "public", reads: [], edits: [] }, model);
  const target = await ask(calls(delegate(task("First brief"))), true, agentId);
  await received(target);
  await say(
    owner,
    target,
    "Extra context. " + "X".repeat(9000) + " " + calls(delegate(task("Second brief"))),
  );
  const result = await received(target, 2);
  expect(result.events.some((it) => it.kind === "summary")).toBe(true);
  expect(pairsIn("Extra context.")).toHaveLength(1);
});
