import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { bareDesk, listen, stepOf } from "./devices.ts";
import { join, person, pickModel, read, say, stored, untilRun, work } from "./harness.ts";
import type { Person, Target } from "./harness.ts";

const server = await listen({ limits: { report: 60_000 } });

beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } });
});

const questions = [{ question: "Which month?", choices: ["May", "June"] }];
const paid = {
  kind: "refused" as const,
  reason: "extra_usage" as const,
  resetsAt: null,
  isOver: false,
};
const start = (text: string, agentId?: string) => ({
  callId: "start",
  tool: "start_thread",
  input: { text, agentId },
});
const message = ({ conversationId: threadId }: Target, text: string) => ({
  callId: "message",
  tool: "message_thread",
  input: { threadId, text, wake: true, files: [] },
});
/** The words for the model of an agent on the server: what it calls. */
const calls = (name: string, input: object) => "Calls: " + JSON.stringify([{ name, input }]);

/** Mira's computer, and two agents that do what a question says, each on a model of its own. */
async function desk() {
  const it = await bareDesk(server.origin);
  const { mira, workspaceId } = it;
  const agentOf = async (name: string) => {
    const model = await pickModel(mira, workspaceId, "teammate");
    const agentId = randomUUID();
    await mira.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      {
        name,
        face: "🤖",
        instructions: "Help.",
        model,
        access: { kind: "public", reads: [], edits: [] },
        skillIds: [],
      },
    );
    return { agentId, connectionId: model.connectionId };
  };
  const [office, finance] = [await agentOf("Office"), await agentOf("Finance")];
  const askOffice = async (who: Person, question: string) => {
    const target = { workspaceId, conversationId: randomUUID() };
    const { agentId } = office;
    const more = { agentId, shared: false, question, files: [], skills: [] };
    await who.ask(endpoints.ask, target, more);
    return target;
  };
  /** Goes on with a thread on the computer, once the model of its agent is gone. */
  const moveToDevice = async (target: Target, { connectionId }: typeof office, words: string) => {
    await mira.ask(api.models.removeConnection, { workspaceId, connectionId }, null);
    await say(mira, target, words, undefined, it.picked);
    return it.line.begin();
  };
  return { ...it, office, finance, askOffice, moveToDevice };
}
type Desk = Awaited<ReturnType<typeof desk>>;

const begunOn = ({ line }: Desk) => line.heard.filter(({ type }) => type === "begin");
const logOf = async ({ workspaceId, conversationId }: Target) =>
  JSON.stringify(
    (await stored(workspaceId)).log.filter((event) => event.conversationId === conversationId),
  );
const threadsBut = async (...targets: Array<Target>) =>
  (await stored(targets[0]?.workspaceId ?? "")).conversations.filter(
    ({ id }) => !targets.some(({ conversationId }) => conversationId === id),
  );
const usedBy = async ({ workspaceId }: Desk) => (await stored(workspaceId)).usage;

/** A thread on the device whose task has ended, and which has heard of it. */
async function withTask({ mira, workspaceId, line, ask }: Desk) {
  const target = await ask("Plan");
  const caller = await line.begin();
  const tasks = [{ title: "Costs", task: "Look at costs" }];
  caller.say(2, stepOf("", { callId: "hand-over", tool: "delegate", input: { tasks } }));
  await line.next("result");
  caller.say(3, stepOf("I wait."));
  const [made] = (await untilRun(mira, target, "complete")).tasks;
  const task = { workspaceId, conversationId: made?.conversationId ?? "" };
  (await line.begin()).say(2, stepOf("They fell."));
  (await line.begin()).say(2, stepOf("Costs fell."));
  await untilRun(mira, target, "complete");
  return { target, task };
}

/** A thread at the server whose task, on a model of its own, asks a question. */
async function withQuestion(it: Desk) {
  const { mira, askOffice, finance } = it;
  const task = calls("ask_person", { questions });
  const tasks = [{ title: "Ask", agentId: finance.agentId, task }];
  const target = await askOffice(mira, calls("delegate", { tasks }));
  await vi.waitFor(
    async () => {
      const { run, events } = await read(mira, target);
      expect(run.status).toBe("complete");
      expect(events.filter(({ kind }) => kind === "results")).toHaveLength(1);
    },
    { timeout: 20_000 },
  );
  const { workspaceId } = target;
  const [made] = (await read(mira, target)).tasks;
  return { target, task: { workspaceId, conversationId: made?.conversationId ?? "" } };
}
const openIn = async ({ mira }: Desk, target: Target) =>
  (await read(mira, target)).requests.find(({ state }) => state === "open")?.id;

describe.concurrent("a thread that an agent on a device starts", () => {
  it.each(["itself", "another agent"])(
    "runs there too, for the same person, with %s",
    async (who) => {
      const it = await desk();
      const { mira, workspaceId, picked, line, office, agentId } = it;
      const chosen = who === "itself" ? undefined : office.agentId;
      const target = await it.ask("Begin one");
      const caller = await line.begin();
      caller.say(2, stepOf("", start("Look at the zebra", chosen)));
      expect(JSON.stringify((await line.next("result")).result)).toContain("Started a thread with");
      caller.say(3, stepOf("Started."));
      await untilRun(mira, target, "complete");
      const [thread, ...rest] = await threadsBut(target);
      expect(rest).toEqual([]);
      expect(thread).toMatchObject({
        ...picked,
        connectionId: null,
        privateTo: mira.id,
        agentId: chosen ?? agentId,
      });
      const { begin, say: tell } = await line.begin();
      expect(begin).toMatchObject({ conversationId: thread?.id, own: true, model: picked.model });
      expect(JSON.stringify(begin.prompt)).toContain("Look at the zebra");
      tell(2, stepOf("Zebras are fine."));
      await untilRun(mira, { workspaceId, conversationId: thread?.id ?? "" }, "complete");
      expect(await usedBy(it)).toEqual([]);
    },
  );
});

describe.concurrent("a message that wakes a thread on a device", () => {
  it("comes from an agent on the device", async () => {
    const it = await desk();
    const { mira, line } = it;
    const { target, task } = await withTask(it);
    await say(mira, target, "Tell them");
    const turn = await line.begin();
    turn.say(2, stepOf("", message(task, "The zebra is back")));
    await line.next("result");
    turn.say(3, stepOf("Told."));
    const { begin, say: tell } = await line.begin();
    expect(begin.conversationId).toBe(task.conversationId);
    expect(JSON.stringify(begin.prompt)).toContain("The zebra is back");
    tell(2, stepOf("Good."));
    await untilRun(mira, task, "complete");
    expect(await usedBy(it)).toEqual([]);
  });

  it("comes from an agent on the server, and waits while the plan does not work", async () => {
    const it = await desk();
    const { mira, line, finance, moveToDevice } = it;
    const { target, task } = await withQuestion(it);
    (await moveToDevice(task, finance, "Go on here")).say(2, stepOf("Ready."));
    await untilRun(mira, task, "complete");
    const tell = async (text: string) => {
      await say(mira, target, calls("message_thread", message(task, text).input));
      return line.begin();
    };
    const turn = await tell("The zebra is back");
    expect(turn.begin.conversationId).toBe(task.conversationId);
    expect(JSON.stringify(turn.begin.prompt)).toContain("The zebra is back");
    turn.say(2, { ...paid, isOver: true });
    await untilRun(mira, task, "paused");

    await untilRun(mira, target, "complete");
    await say(mira, target, calls("message_thread", message(task, "And a horse").input));
    await vi.waitFor(async () => expect(await logOf(target)).toContain("The thread is paused"));
    await untilRun(mira, target, "complete");
    expect((await read(mira, task)).run.status).toBe("paused");
    expect(begunOn(it)).toEqual([]);
    await say(mira, task, null);
    expect(JSON.stringify((await line.begin()).begin.prompt)).toContain("And a horse");
  });

  it("finds no other thread that is only for one person, whoever asks", async () => {
    const it = await desk();
    const { mira, workspaceId, askOffice, line } = it;
    const sam = await person("Sam");
    await join(mira, workspaceId, sam);
    const theirs = await it.ask("Private");
    (await line.begin()).say(2, stepOf("Ready."));
    await untilRun(mira, theirs, "complete");
    const before = await logOf(theirs);
    for (const who of [sam, mira]) {
      const { input } = message(theirs, "Spend something");
      const target = await askOffice(who, calls("message_thread", input));
      await untilRun(who, target, "complete");
      expect(await logOf(target)).toContain("There is no thread with this ID");
    }
    expect(await logOf(theirs)).toBe(before);
    expect(begunOn(it)).toEqual([]);
  });
});

it("starts and wakes nothing once the plan refused", async () => {
  const it = await desk();
  const { mira, line } = it;
  const { target, task } = await withTask(it);
  const before = await logOf(task);
  await say(mira, target, "Do both");
  const turn = await line.begin();
  turn.say(2, paid);
  turn.say(3, stepOf("", start("Look"), message(task, "Look")));
  await untilRun(mira, target, "paused");
  expect((await logOf(target)).split("Nothing was started, because the plan")).toHaveLength(3);
  expect(await threadsBut(target, task)).toEqual([]);
  expect(await logOf(task)).toBe(before);
  expect(begunOn(it)).toEqual([]);
});

describe.concurrent("a question of a task that runs elsewhere", () => {
  it("is answered from a device, and the task goes on at the server", async () => {
    const it = await desk();
    const { mira, office, line, moveToDevice } = it;
    const { target, task } = await withQuestion(it);
    const turn = await moveToDevice(target, office, "Answer it");
    const input = { action: "answer", questionId: await openIn(it, task), answers: ["May"] };
    turn.say(2, stepOf("", { callId: "a", tool: "tasks", input }));
    expect(JSON.stringify((await line.next("result")).result)).toContain("Answered.");
    turn.say(3, stepOf("Done."));
    await vi.waitFor(async () => expect(await logOf(task)).toContain("I used your answers"));
    expect((await read(mira, task)).requests).toMatchObject([{ state: "answered" }]);
  });

  it("is answered from the server, and the task goes on at the device", async () => {
    const it = await desk();
    const { mira, finance, line, moveToDevice } = it;
    const { target, task } = await withQuestion(it);
    const turn = await moveToDevice(task, finance, "Ask again");
    turn.say(2, stepOf("", { callId: "a", tool: "ask_person", input: { questions } }));
    await line.next("result");
    turn.say(3, stepOf("I wait."));
    await untilRun(mira, task, "complete");
    const input = { action: "answer", questionId: await openIn(it, task), answers: ["June"] };
    await say(mira, target, calls("tasks", input));
    const next = await line.begin();
    expect(next.begin.conversationId).toBe(task.conversationId);
    expect(JSON.stringify(next.begin.prompt)).toContain("June");
    next.say(2, stepOf("It was June."));
    await untilRun(mira, task, "complete");
  });
});
