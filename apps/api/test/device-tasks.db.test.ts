import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { Transaction } from "@company/db";
import { api } from "@company/shared";
import type { ToDevice, TurnPart } from "@company/shared";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { addCheckpoint } from "./crash-desk.ts";
import {
  bareDesk,
  bareDevice,
  goOnCompany,
  heardSecondsAgo,
  listen,
  stepOf,
  untilOffered,
  untilWaits,
} from "./devices.ts";
import {
  found,
  join,
  person,
  pickModel,
  read,
  requestsAbout,
  say,
  stop,
  stored,
  unrestricted,
  untilRun,
  untilWants,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";

const server = await listen({ limits: { report: 60_000 } });

beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } });
});

type Desk = Awaited<ReturnType<typeof bareDesk>>;
type Line = Desk["line"];
type Begun = Omit<Extract<ToDevice, { type: "begin" }>, "type"> & {
  say: (number: number, part: TurnPart) => void;
};
const questions = [{ question: "Which month?", choices: ["May", "June"] }];

/** Mira's computer, and another agent of theirs on a model that the workspace pays. */
async function desk() {
  const it = await bareDesk(server.origin);
  const { mira, workspaceId } = it;
  const company = await pickModel(mira, workspaceId, "works");
  const agentId = randomUUID();
  await mira.ask(
    api.agents.create,
    { workspaceId, agentId },
    {
      name: "Finance",
      face: "📊",
      instructions: "Look at costs.",
      model: company,
      access: { kind: "private" },
      skillIds: [],
    },
  );
  return { ...it, company, financeId: agentId };
}

const handOver = (titles: Array<string>, agentId?: string) => ({
  callId: "hand-over",
  tool: "delegate",
  input: { tasks: titles.map((title) => ({ title, task: `Look at ${title}`, agentId })) },
});

/** Mira's agent on the device hands these over and ends its answer. */
async function handedOver(it: Desk, titles: Array<string>, agentId?: string) {
  const target = await it.ask("Plan");
  const caller = await it.line.begin();
  caller.say(2, stepOf("", handOver(titles, agentId)));
  await it.line.next("result");
  caller.say(3, stepOf("I wait for them."));
  const { tasks } = await untilRun(it.mira, target, "complete");
  expect(tasks.map(({ title }) => title)).toEqual(titles);
  const threads = tasks.map(({ id, conversationId }) => ({
    taskId: id,
    workspaceId: it.workspaceId,
    conversationId: conversationId ?? "",
  }));
  return { target, threads };
}

const begunOn = ({ heard }: Line) => heard.filter(({ type }) => type === "begin");
/** Takes the next turn, which has to be of this thread. */
async function turnOf(line: Line, { conversationId }: Target): Promise<Begun> {
  const turn = await line.begin();
  expect(turn.begin.conversationId).toBe(conversationId);
  return turn;
}

const answer = (callId: string, more: object) =>
  stepOf("", { callId, tool: "tasks", input: { action: "answer", ...more } });

const untilTask = (who: Person, target: Target, expected: object, place = 0) =>
  vi.waitFor(
    async () => {
      const { tasks } = await read(who, target);
      expect(tasks[place]).toMatchObject(expected);
      return tasks;
    },
    { timeout: 20_000 },
  );
/** The caller had ended its answer, so it is complete until the results come. */
const untilPaused = (who: Person, target: Target) =>
  vi.waitFor(async () => {
    const { run } = await read(who, target);
    expect(run).toMatchObject({
      status: "paused",
      reason: { kind: "plan_failed", because: "extra_usage" },
    });
  });
const resultsIn = async (who: Person, target: Target) =>
  (await read(who, target)).events.flatMap((event) => (event.kind === "results" ? [event] : []));
const chosenIn = async ({ workspaceId, conversationId }: Target) => {
  const thread = (await stored(workspaceId)).conversations.find(({ id }) => id === conversationId);
  return [thread?.deviceId, thread?.harness, thread?.model, thread?.connectionId];
};
const usedBy = async (workspaceId: string) => (await stored(workspaceId)).usage;

const untilResults = (who: Person, target: Target) =>
  vi.waitFor(async () => expect(await resultsIn(who, target)).toHaveLength(1));

/**
 * Holds up whatever does this to that thread, until `during` is over. It has the time
 * limit of every transaction and begins before what it holds up, so on a slow computer it ends first.
 */
async function holdingUp(
  what: "UPDATE ON run" | "UPDATE ON conversation" | "INSERT ON turn",
  when: string,
  during: (tx: Transaction) => Promise<void>,
) {
  onTestFinished(async () => {
    await unrestricted((tx) => tx.$executeRaw`DROP FUNCTION checkpoint() CASCADE`);
  });
  await unrestricted(async (tx) => {
    await addCheckpoint(tx);
    await tx.$executeRawUnsafe(
      `CREATE TRIGGER checkpoint BEFORE ${what} FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION checkpoint()`,
    );
  });
  await unrestricted(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(4720)`;
    await during(tx);
  });
}

/** Two tasks at work on the device. */
const atWork = async () => {
  const it = await desk();
  const { threads } = await handedOver(it, ["May", "June"]);
  const turns = [await it.line.begin(), await it.line.begin()];
  const [may, june] = threads.map((thread) => {
    const turn = turns.find(({ begin }) => begin.conversationId === thread.conversationId);
    return { ...thread, tell: turn!.say };
  });
  return { ...it, may: may!, june: june! };
};

const command = {
  tool: "mac",
  input: {
    tool: "Bash",
    input: { command: "touch made" },
    platform: "macos",
    isMasked: false,
    isCut: false,
  },
};

const asks = (callId: string) => ({
  kind: "asks" as const,
  callId,
  sha: "a".repeat(64),
  stamp: null,
  folder: null,
});

/** The connection breaks, and Runhall has not heard from the computer for a minute. */
async function loses({ deviceId, line }: Desk) {
  await line.hangUp();
  await heardSecondsAgo(deviceId, 61);
}

describe.concurrent("tasks that an agent on a device hands over", () => {
  it("run on the same device, also by an agent with a model of the workspace", async () => {
    const it = await desk();
    const { mira, workspaceId, deviceId, line, financeId } = it;
    const { target, threads } = await handedOver(it, ["the zebra costs"], financeId);
    const [thread] = threads;
    const task = await turnOf(line, thread!);
    expect(task.begin).toMatchObject({ harness: "scripted", model: "bare" });
    expect(task.begin.instructions).toContain("Look at costs.");
    const seen = await read(mira, thread!);
    expect([seen.agent.id, seen.device, seen.shared]).toEqual([financeId, "Sam’s MacBook", false]);
    expect(await chosenIn(thread!)).toEqual([deviceId, "scripted", "bare", null]);
    task.say(2, stepOf("They fell by 7%."));
    const next = await turnOf(line, target);
    expect(JSON.stringify(next.begin.prompt)).toContain("They fell by 7%.");
    next.say(2, stepOf("Costs fell."));
    await untilTask(mira, target, { state: "complete", open: false });
    expect(await resultsIn(mira, target)).toHaveLength(1);
    expect(await usedBy(workspaceId)).toEqual([]);
    expect(requestsAbout("the zebra costs")).toHaveLength(0);
  });

  it("run five at a time, and the caller hears all of them together", async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const titles = ["May", "June", "July", "August", "September"];
    const { target } = await handedOver(it, titles);
    const turns = [];
    for (const _ of titles) {
      turns.push(await line.begin());
    }
    expect(new Set(turns.map(({ begin }) => begin.conversationId)).size).toBe(5);
    for (const { say: tell } of turns) {
      tell(2, stepOf("Looked."));
    }
    const next = await turnOf(line, target);
    next.say(2, stepOf("All looked at."));
    await untilTask(mira, target, { open: false }, 4);
    expect(await resultsIn(mira, target)).toMatchObject([{ done: titles.map(() => ({})) }]);
    expect(await usedBy(workspaceId)).toEqual([]);
  });

  it("get an answer from the agent on the same choice, which says what is missing", async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const { target, threads } = await handedOver(it, ["costs"]);
    const [thread] = threads;
    const task = await turnOf(line, thread!);
    task.say(2, stepOf("", { callId: "ask", tool: "ask_person", input: { questions } }));
    await line.next("result");
    task.say(3, stepOf("I wait."));
    const caller = await turnOf(line, target);
    const [card] = (await read(mira, thread!)).requests;
    expect(JSON.stringify(caller.begin.prompt)).toContain(card?.id);
    caller.say(2, answer("a", { answers: ["May"] }));
    expect(JSON.stringify(await line.next("result"))).toContain("answer needs questionId");
    const { taskId } = thread!;
    const both = { action: "stop", taskId, questionId: card?.id, answers: ["May"] };
    caller.say(3, stepOf("", { callId: "b", tool: "tasks", input: both }));
    expect(JSON.stringify(await line.next("result"))).toContain("stop needs only taskId");
    expect(await read(mira, thread!)).toMatchObject({
      run: { status: "complete" },
      requests: [{ state: "open" }],
    });
    caller.say(4, answer("c", { questionId: card?.id, answers: ["May"] }));
    expect(JSON.stringify(await line.next("result"))).toContain("Answered");
    caller.say(5, stepOf("Answered."));
    const after = await turnOf(line, thread!);
    expect(JSON.stringify(after.begin.prompt)).toContain("May");
    after.say(2, stepOf("May it is."));
    (await turnOf(line, target)).say(2, stepOf("Done."));
    await untilTask(mira, target, { state: "complete", open: false });
    expect(await usedBy(workspaceId)).toEqual([]);
  });

  it("start paused when the call was allowed after the device had gone", async () => {
    const it = await desk();
    const { mira, workspaceId, agentId, deviceId, line, financeId, company } = it;
    const rule = { workspaceId, agentId, tool: "delegate" };
    await mira.ask(api.agentTools.set, rule, { rule: "ask", base: "on" });
    const target = await it.ask("Plan");
    const caller = await line.begin();
    caller.say(2, stepOf("", handOver(["costs"], financeId)));
    await line.next("result");
    caller.say(3, stepOf("I wait."));
    const { requests } = await untilRun(mira, target, "complete");
    await mira.ask(api.devices.disconnect, { workspaceId, deviceId }, null);
    const key = { workspaceId, requestId: requests[0]?.id ?? "" };
    await mira.ask(api.requests.decide, key, { decision: "allow", allowance: "once" });
    const [task] = await untilTask(mira, target, { state: "waiting", reason: "model_removed" });
    const thread = { workspaceId, conversationId: task?.conversationId ?? "" };
    expect((await read(mira, thread)).run).toMatchObject({
      status: "paused",
      reason: "model_removed",
    });
    expect(await chosenIn(thread)).toEqual([null, null, null, null]);
    expect(await usedBy(workspaceId)).toEqual([]);
    // Its person decides what pays for it.
    await say(mira, thread, "Go on", undefined, company);
    await untilRun(mira, thread, "complete");
  });
});

describe.concurrent("tasks whose device is away", () => {
  it("wait for it as work under way, and go on once", async () => {
    const it = await desk();
    const { mira, device, line } = it;
    const { target, threads } = await handedOver(it, ["costs"]);
    const [thread] = threads;
    await turnOf(line, thread!);
    await loses(it);
    await untilWaits(mira, thread!);
    await untilTask(mira, target, {
      state: "working",
      reason: null,
      open: true,
      activity: { status: "queued", waitsFor: "Sam’s MacBook" },
    });
    expect((await read(mira, target)).run.status).toBe("complete");
    const back = await device.dial();
    const again = await turnOf(back, thread!);
    await untilTask(mira, target, { state: "working", activity: { waitsFor: null } });
    again.say(2, stepOf("They fell."));
    (await turnOf(back, target)).say(2, stepOf("Done."));
    await untilTask(mira, target, { state: "complete", open: false });
    expect(await resultsIn(mira, target)).toHaveLength(1);
  });

  it("move alone to the company server and still report to a caller on the device, once", async () => {
    const it = await desk();
    const { mira, workspaceId, deviceId, device, line, company } = it;
    const { target, threads } = await handedOver(it, ["costs"]);
    const [thread] = threads;
    await turnOf(line, thread!);
    await loses(it);
    await untilWaits(mira, thread!);
    await goOnCompany(mira, thread!, company);
    await untilRun(mira, thread!, "complete");
    // Its caller stays on the device, so it waits there for its turn.
    await untilWaits(mira, target);
    expect(await chosenIn(target)).toEqual([deviceId, "scripted", "bare", null]);
    const back = await device.dial();
    (await turnOf(back, target)).say(2, stepOf("Done."));
    await untilTask(mira, target, { state: "complete", open: false });
    expect(await resultsIn(mira, target)).toHaveLength(1);
    expect((await stored(workspaceId)).tasks).toMatchObject([
      { callerConversationId: target.conversationId, conversationId: thread!.conversationId },
    ]);
  });

  it("stay on the device when their caller moves, and report to it there", async () => {
    const it = await desk();
    const { mira, workspaceId, deviceId, device, line, company } = it;
    const { target, threads } = await handedOver(it, ["costs"]);
    const [thread] = threads;
    await turnOf(line, thread!);
    await loses(it);
    await untilWaits(mira, thread!);
    await say(mira, target, "And then?");
    await untilWaits(mira, target);
    await goOnCompany(mira, target, company);
    await untilRun(mira, target, "complete");
    expect(await chosenIn(thread!)).toEqual([deviceId, "scripted", "bare", null]);
    await untilWaits(mira, thread!);
    const back = await device.dial();
    (await turnOf(back, thread!)).say(2, stepOf("They fell."));
    await untilTask(mira, target, { state: "complete", open: false });
    await untilRun(mira, target, "complete");
    expect(await resultsIn(mira, target)).toHaveLength(1);
    expect(back.heard.filter(({ type }) => type === "begin")).toEqual([]);
    expect(await usedBy(workspaceId)).not.toEqual([]);
  });

  it("pause at Disconnect, and their caller still hears what the others found", async () => {
    const it = await desk();
    const { mira, workspaceId, deviceId, line, company } = it;
    const { target, threads } = await handedOver(it, ["May", "June"]);
    const turns = [await line.begin(), await line.begin()];
    const first = turns.find(({ begin }) => begin.conversationId === threads[0]?.conversationId);
    first?.say(2, stepOf("May was cheap."));
    await untilTask(mira, target, { state: "complete" });
    await loses(it);
    await untilWaits(mira, threads[1]!);
    expect(await resultsIn(mira, target)).toEqual([]);
    await mira.ask(api.devices.disconnect, { workspaceId, deviceId }, null);
    await untilTask(mira, target, { state: "waiting", reason: "model_removed" }, 1);
    await vi.waitFor(
      async () => {
        expect(await resultsIn(mira, target)).toMatchObject([{ done: [{}], waiting: [{}] }]);
      },
      { timeout: 20_000 },
    );
    expect((await untilRun(mira, target, "paused")).run.reason).toBe("model_removed");
    expect(await usedBy(workspaceId)).toEqual([]);
    await say(mira, target, "Go on", undefined, company);
    await untilRun(mira, target, "complete");
  });
});

describe.concurrent("an answer that the plan no longer covers", () => {
  const paid = {
    kind: "refused" as const,
    reason: "extra_usage" as const,
    resetsAt: null,
    isOver: false,
  };

  it("hands nothing over until its person tries again", async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const target = await it.ask("Plan");
    const caller = await line.begin();
    caller.say(2, paid);
    caller.say(3, stepOf("", handOver(["costs"])));
    const { run, tasks } = await untilRun(mira, target, "paused");
    expect([run.reason, tasks]).toMatchObject([{ because: "extra_usage" }, []]);
    expect(begunOn(line)).toEqual([]);
    await say(mira, target, null);
    const again = await turnOf(line, target);
    expect(JSON.stringify(again.begin.prompt)).toContain("Nothing was handed over");
    again.say(2, stepOf("", handOver(["costs"])));
    await line.next("result");
    again.say(3, stepOf("I wait."));
    const [task] = (await untilRun(mira, target, "complete")).tasks;
    await turnOf(line, { workspaceId, conversationId: task?.conversationId ?? "" });
  });

  it("does not let a task go on either, and leaves its question to the person", async () => {
    const it = await desk();
    const { mira, line } = it;
    const { target, threads } = await handedOver(it, ["costs"]);
    const [thread] = threads;
    const task = await turnOf(line, thread!);
    task.say(2, stepOf("", { callId: "ask", tool: "ask_person", input: { questions } }));
    await line.next("result");
    task.say(3, stepOf("I wait."));
    const caller = await turnOf(line, target);
    const [card] = (await read(mira, thread!)).requests;
    caller.say(2, paid);
    caller.say(3, answer("a", { questionId: card?.id, answers: ["May"] }));
    await untilRun(mira, target, "paused");
    expect(await read(mira, thread!)).toMatchObject({
      run: { status: "complete" },
      requests: [{ state: "open" }],
    });
    expect(begunOn(line)).toEqual([]);
  });

  it("completes the task and pauses its caller before the next request", async () => {
    const it = await desk();
    const { mira, line } = it;
    const { target, threads } = await handedOver(it, ["costs"]);
    const task = await turnOf(line, threads[0]!);
    task.say(2, paid);
    task.say(3, stepOf("They fell by 7%."));
    await untilPaused(mira, target);
    await untilTask(mira, target, { state: "complete" });
    expect((await read(mira, threads[0]!)).run.status).toBe("complete");
    expect(begunOn(line)).toEqual([]);
    await say(mira, target, null);
    const caller = await turnOf(line, target);
    expect(JSON.stringify(caller.begin.prompt)).toContain("They fell by 7%.");
    caller.say(2, stepOf("Costs fell."));
    await untilRun(mira, target, "complete");
    expect(await resultsIn(mira, target)).toHaveLength(1);
  });

  it("pauses the task when the coding tool did not finish the answer", async () => {
    const it = await desk();
    const { mira, line } = it;
    const { target, threads } = await handedOver(it, ["costs"]);
    const task = await turnOf(line, threads[0]!);
    task.say(2, paid);
    task.say(3, { ...stepOf("They fell by"), isLast: false });
    task.say(4, { ...paid, isOver: true });
    await untilTask(mira, target, { state: "waiting", reason: { because: "extra_usage" } });
    expect(await resultsIn(mira, target)).toEqual([]);
  });

  it.each([
    ["was paid", false],
    ["has paused its task", true],
  ])("pauses the caller of several tasks when one of them %s", async (_, isPaused) => {
    const it = await desk();
    const { mira, line, company } = it;
    const { target, threads } = await handedOver(it, ["May", "June"]);
    const turns = [await line.begin(), await line.begin()];
    const of = (place: number) =>
      turns.find(({ begin }) => begin.conversationId === threads[place]?.conversationId);
    of(0)?.say(2, { ...paid, isOver: isPaused });
    if (!isPaused) {
      of(0)?.say(3, stepOf("May was cheap."));
    }
    await untilTask(mira, target, { state: isPaused ? "waiting" : "complete" });
    of(1)?.say(2, stepOf("June was dear."));
    await untilPaused(mira, target);
    expect(begunOn(line)).toEqual([]);
    await goOnCompany(mira, target, company);
    await untilRun(mira, target, "complete");
    expect(await resultsIn(mira, target)).toHaveLength(1);
    expect(begunOn(line)).toEqual([]);
  });

  it("also pauses a caller that is still at work", async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const target = await it.ask("Plan");
    const caller = await line.begin();
    caller.say(2, stepOf("", handOver(["costs"])));
    await line.next("result");
    const [open] = (await read(mira, target)).tasks;
    const task = await turnOf(line, { workspaceId, conversationId: open?.conversationId ?? "" });
    task.say(2, paid);
    task.say(3, stepOf("They fell by 7%."));
    await untilTask(mira, target, { state: "complete" });
    await vi.waitFor(async () => expect(await resultsIn(mira, target)).toHaveLength(1));
    caller.say(3, stepOf("I wait for them."));
    await untilPaused(mira, target);
    expect(begunOn(line)).toEqual([]);
  });

  it("asks before the caller hears the question of a task whose waiting answer was paid", async () => {
    const it = await desk();
    const { mira, line } = it;
    const { target, threads } = await handedOver(it, ["costs"]);
    const task = await turnOf(line, threads[0]!);
    task.say(2, stepOf("", { callId: "ask", tool: "ask_person", input: { questions } }));
    await line.next("result");
    task.say(3, paid);
    task.say(4, stepOf("I wait."));
    await untilPaused(mira, target);
    expect(begunOn(line)).toEqual([]);
  });

  it("asks before a task goes on with its own task after a paid waiting answer", async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const { threads } = await handedOver(it, ["May"]);
    const middle = threads[0]!;
    const task = await turnOf(line, middle);
    task.say(2, stepOf("", handOver(["June"])));
    await line.next("result");
    const [below] = (await read(mira, middle)).tasks;
    const june = await turnOf(line, { workspaceId, conversationId: below?.conversationId ?? "" });
    task.say(3, paid);
    task.say(4, stepOf("I wait."));
    await untilRun(mira, middle, "complete");
    june.say(2, stepOf("June was dear."));
    await untilPaused(mira, middle);
    expect(begunOn(line)).toEqual([]);
  });

  it("begins no other task that a caller at work hands over after a paid one", async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const target = await it.ask("Plan");
    const caller = await line.begin();
    caller.say(2, stepOf("", handOver(["May"])));
    await line.next("result");
    const [open] = (await read(mira, target)).tasks;
    const may = await turnOf(line, { workspaceId, conversationId: open?.conversationId ?? "" });
    may.say(2, paid);
    may.say(3, stepOf("May was cheap."));
    await untilResults(mira, target);
    const [again] = handOver(["June"]).input.tasks;
    caller.say(3, stepOf("", { callId: "again", tool: "delegate", input: { tasks: [again] } }));
    await untilPaused(mira, target);
    // June would begin a moment later.
    expect((await read(mira, target)).tasks.map(({ title }) => title)).toEqual(["May"]);
    expect(begunOn(line)).toEqual([]);
  });

  it("asks also when the caller had paused for another reason, and only once for all", async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const target = await it.ask("Plan");
    const caller = await line.begin();
    caller.say(2, stepOf("", handOver(["May", "June"])));
    await line.next("result");
    const { tasks } = await read(mira, target);
    const turns = [await line.begin(), await line.begin()];
    const of = (place: number) =>
      turns.find(({ begin }) => begin.conversationId === tasks[place]?.conversationId);
    caller.say(3, { kind: "failed", reason: "failed" });
    await untilRun(mira, target, "paused");
    of(0)?.say(2, { ...paid, isOver: true });
    of(1)?.say(2, stepOf("June was dear."));
    await untilResults(mira, target);
    await say(mira, target, null);
    await untilPaused(mira, target);
    expect(begunOn(line)).toEqual([]);
    await say(mira, target, null);
    const next = [await line.begin(), await line.begin()];
    expect(next.map(({ begin }) => begin.conversationId).toSorted()).toEqual(
      [target.conversationId, tasks[0]?.conversationId ?? ""].toSorted(),
    );
    // The next paid turn asks again.
    const again = next.find(({ begin }) => begin.conversationId === tasks[0]?.conversationId);
    again?.say(2, { ...paid, isOver: true });
    await untilPaused(mira, { workspaceId, conversationId: tasks[0]?.conversationId ?? "" });
  });

  it("does not hold up a caller that the company pays for by then", async () => {
    const it = await desk();
    const { mira, line, device, company } = it;
    const { target, threads } = await handedOver(it, ["costs"]);
    await turnOf(line, threads[0]!);
    await loses(it);
    await untilWaits(mira, threads[0]!);
    await say(mira, target, "And then?");
    await untilWaits(mira, target);
    await goOnCompany(mira, target, company);
    await untilRun(mira, target, "complete");
    const task = await turnOf(await device.dial(), threads[0]!);
    task.say(2, paid);
    task.say(3, stepOf("They fell by 7%."));
    await untilTask(mira, target, { state: "complete", open: false });
    await untilRun(mira, target, "complete");
    expect(await resultsIn(mira, target)).toHaveLength(1);
  });
});

it("does not try a failed plan again from the row of a task", async () => {
  const it = await desk();
  const { mira, line } = it;
  const { target, threads } = await handedOver(it, ["costs", "sales"]);
  const turns = [await line.begin(), await line.begin()];
  const of = (place: number) =>
    turns.find(({ begin }) => begin.conversationId === threads[place]?.conversationId);
  const refused = { kind: "refused" as const, reason: "extra_usage" as const, resetsAt: null };
  of(0)?.say(2, { ...refused, isOver: true });
  await untilTask(mira, target, { state: "waiting", reason: { kind: "plan_failed" } });
  const key = { ...target, taskId: threads[0]!.taskId };
  await mira.ask(api.tasks.continue, key, null);
  expect((await read(mira, threads[0]!)).run.status).toBe("paused");
  // In its own thread it does.
  await untilOffered(mira, target.workspaceId);
  await say(mira, threads[0]!, null);
  await turnOf(line, threads[0]!);
});

describe("a plan that begins to cost extra while others work", () => {
  const paid = {
    kind: "refused" as const,
    reason: "extra_usage" as const,
    resetsAt: null,
    isOver: true,
  };

  it.each(["before", "after"])(
    "goes on with every task, also one that pauses right %s its person tries again",
    { timeout: 60_000 },
    async (order) => {
      const it = await desk();
      const { mira, line } = it;
      const { threads } = await handedOver(it, ["May", "June"]);
      const [may, june] = [threads[0]!, threads[1]!];
      const turns = [await line.begin(), await line.begin()];
      const of = ({ conversationId }: Target) =>
        turns.find(({ begin }) => begin.conversationId === conversationId);
      of(may)?.say(2, paid);
      await untilPaused(mira, may);
      // June needs another turn, and may not have one.
      const pauses = () => of(june)?.say(2, { kind: "failed", reason: "retry" });
      let tried: Promise<unknown> = Promise.resolve();
      const triesAgain = () => {
        tried = say(mira, may, null);
      };
      const [first, second] = order === "before" ? [pauses, triesAgain] : [triesAgain, pauses];
      const { conversationId } = order === "before" ? june : may;
      const change =
        order === "before"
          ? "NEW.status = 'paused'"
          : "OLD.status = 'paused' AND NEW.status <> 'paused'";
      await holdingUp(
        "UPDATE ON run",
        `NEW.conversation_id = '${conversationId}' AND ${change}`,
        async (tx) => {
          first();
          await untilWants(tx, /"run"/u);
          second();
          await untilWants(tx, /top_thread/u);
        },
      );
      await tried;
      const next = [await line.begin(), await line.begin()];
      expect(next.map(({ begin }) => begin.conversationId).toSorted()).toEqual(
        [may.conversationId, june.conversationId].toSorted(),
      );
    },
  );

  it("gives a task at work no result to go on with", { timeout: 60_000 }, async () => {
    const { mira, line, may, june } = await atWork();
    may.tell(2, paid);
    await untilPaused(mira, may);
    june.tell(2, stepOf("", { callId: "look", tool: "tasks", input: { action: "list" } }));
    await untilPaused(mira, june);
    expect(line.heard.filter(({ type }) => type === "result")).toEqual([]);
    expect(begunOn(line)).toEqual([]);
    await say(mira, june, null);
    const next = [await line.begin(), await line.begin()];
    const again = next.find(({ begin }) => begin.conversationId === june.conversationId);
    expect(JSON.stringify(again?.begin.prompt)).toContain("look");
  });

  it("lets a task at work run no command that was allowed", { timeout: 60_000 }, async () => {
    const { mira, workspaceId, line, may, june } = await atWork();
    june.tell(2, stepOf("", { ...command, callId: "first" }));
    june.tell(3, asks("first"));
    await line.next("result");
    june.tell(4, stepOf("I wait."));
    await untilRun(mira, june, "complete");
    const [card] = (await read(mira, june)).requests;
    await mira.ask(
      api.requests.decide,
      { workspaceId, requestId: card!.id },
      { decision: "allow", allowance: "once" },
    );
    const back = await turnOf(line, june);
    back.say(2, stepOf("", { ...command, callId: "second" }));
    may.tell(2, paid);
    await untilPaused(mira, may);
    back.say(3, asks("second"));
    await untilPaused(mira, june);
    expect(line.heard.filter(({ type }) => type === "result")).toEqual([]);
    expect((await stored(workspaceId)).log.filter(({ kind }) => kind === "sent")).toEqual([]);
    expect(begunOn(line)).toEqual([]);
  });

  it(
    "begins no turn between the check and what another task says",
    { timeout: 60_000 },
    async () => {
      const it = await desk();
      const { mira, line } = it;
      const { threads } = await handedOver(it, ["May", "June"]);
      const turns = [await line.begin(), await line.begin()];
      const [may, june] = threads.map(({ conversationId }) =>
        turns.find(({ begin }) => begin.conversationId === conversationId),
      );
      await holdingUp(
        "INSERT ON turn",
        `NEW.begin->>'conversationId' = '${threads[1]!.conversationId}'`,
        async (tx) => {
          june?.say(2, { kind: "failed", reason: "retry" });
          await untilWants(tx, /INSERT INTO .*"turn"/u);
          may?.say(2, paid);
          await untilWants(tx, /add_turn_part/u);
        },
      );
      // June was first, and this is its last turn.
      const last = await turnOf(line, threads[1]!);
      await untilPaused(mira, threads[0]!);
      last.say(2, { kind: "failed", reason: "retry" });
      await untilPaused(mira, threads[1]!);
      expect(begunOn(line)).toEqual([]);
    },
  );

  it(
    "asks also in a task whose person can no longer open its caller",
    { timeout: 60_000 },
    async () => {
      const [mira, sam] = [await person("Mira"), await person("Sam")];
      const workspaceId = await found(mira);
      await join(mira, workspaceId, sam);
      const roleId = randomUUID();
      const mayRead = (memberIds: Array<string>) =>
        mira.ask(
          api.people.saveReadRole,
          { workspaceId, roleId },
          { name: "Finance", memberIds, unrestricted: false },
        );
      await mayRead([mira.id, sam.id]);
      const agent = async (name: string, reads: Array<string>) => {
        const agentId = randomUUID();
        await mira.ask(
          api.agents.create,
          { workspaceId, agentId },
          {
            name,
            face: "📊",
            instructions: "Look at costs.",
            model: null,
            skillIds: [],
            access: { kind: "public", reads, edits: [] },
          },
        );
        return agentId;
      };
      const [closed, open] = [await agent("Finance", [roleId]), await agent("Office", [])];
      const device = await bareDevice(sam, workspaceId, { origin: server.origin, model: "bare" });
      const line = await device.dial();
      await untilOffered(sam, workspaceId);
      const target = { workspaceId, conversationId: randomUUID() };
      await sam.ask(api.conversations.ask, target, {
        agentId: closed,
        shared: false,
        question: "Plan",
        files: [],
        skills: [],
        model: { deviceId: device.requestId, harness: "scripted", model: "bare" },
      });
      const caller = await line.begin();
      caller.say(2, stepOf("", handOver(["May"], open)));
      await line.next("result");
      caller.say(3, stepOf("I wait."));
      await untilRun(sam, target, "complete");
      const task = await line.begin();
      const may = { workspaceId, conversationId: task.begin.conversationId };
      await mayRead([mira.id]);
      await expect(read(sam, target)).rejects.toThrow("404");
      task.say(2, paid);
      await untilPaused(sam, may);
      expect(begunOn(line)).toEqual([]);
      await say(sam, may, null);
      await turnOf(line, may);
    },
  );

  it("lets Stop end everything while a task hears of it", { timeout: 60_000 }, async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const target = await it.ask("Plan");
    const caller = await line.begin();
    caller.say(2, stepOf("", handOver(["May"])));
    await line.next("result");
    const [task] = (await read(mira, target)).tasks;
    const may = { workspaceId, conversationId: task?.conversationId ?? "" };
    const turn = await turnOf(line, may);
    let stopped: Promise<unknown> = Promise.resolve();
    await holdingUp("UPDATE ON conversation", `NEW.id = '${target.conversationId}'`, async (tx) => {
      stopped = stop(mira, target);
      await untilWants(tx, /"conversation"/u);
      turn.say(2, paid);
      await untilWants(tx, /add_turn_part/u);
      // Whoever waits looks for a deadlock once, after a second. Then only Stop can find one.
      await sleep(1500);
    });
    await stopped;
    expect((await read(mira, target)).run.status).toBe("stopped");
    expect((await read(mira, may)).run.status).toBe("stopped");
  });
});
