import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  bareDevice,
  heardSecondsAgo,
  listen,
  stepOf,
  untilOffered,
  untilOnline,
  untilWaits,
} from "./devices.ts";
import { outcome, problem, read, say, unrestricted, untilRun, work } from "./harness.ts";
import {
  ask,
  bringForward,
  comeDue,
  WEEKLY,
  HOUR_MS,
  hoursAgo,
  look,
  makeDue,
  office,
  onceIn,
  PLAIN,
  routineOf,
  runNow,
  save,
  see,
  tell,
  troubleOf,
  untilLast,
  untilRuns,
} from "./routines.ts";

beforeAll(async () => {
  await work();
});

/** Mira’s MacBook, and a routine that Mira asked for in a thread on it. */
async function desk(more: object = {}) {
  const at = await office();
  const { mira, workspaceId, agentId } = at;
  const { origin } = await listen();
  const device = await bareDevice(mira, workspaceId, { origin, model: "bare" });
  const line = await device.dial();
  await untilOffered(mira, workspaceId);
  const { requestId: deviceId } = device;
  const thread = { workspaceId, conversationId: randomUUID() };
  await mira.ask(api.conversations.ask, thread, {
    agentId,
    shared: false,
    question: "Look at the projects each Friday.",
    files: [],
    skills: [],
    model: { deviceId, harness: "scripted", model: "bare" },
  });
  const { name: tool, input } = save({
    name: "Weekly",
    instruction: PLAIN,
    when: [WEEKLY],
    ...more,
  });
  const { say } = await line.begin();
  say(2, stepOf("", { callId: "a", tool, input }));
  await line.next("result");
  say(3, stepOf("Every Friday."));
  await untilRun(mira, thread, "complete");
  const [routine] = await mira.ask(api.routines.listOfAgent, at.agentOf(), null);
  const leave = async (from: Awaited<ReturnType<typeof device.dial>>) => {
    await from.hangUp();
    await heardSecondsAgo(deviceId, 61);
  };
  return { ...at, deviceId, device, line, leave, thread, id: routine?.id ?? "" };
}

/** Its run used up the plan, and Mira presses Continue there while the MacBook is away. */
async function continued(more?: object) {
  const at = await desk(more);
  const { mira, id } = at;
  await comeDue(id, hoursAgo(2));
  const refused = { kind: "refused", reason: "limit", resetsAt: null, isOver: true } as const;
  (await at.line.begin()).say(2, refused);
  const old = await untilLast(mira, at, id, "failed");
  await at.leave(at.line);
  await say(mira, old, null);
  await untilLast(mira, at, id, "waits");
  return { at, old };
}

describe.concurrent("a run that a person continued while their computer is away", () => {
  it("stays in the thread where the routine answers, and the next time waits for it", async () => {
    const { at, old } = await continued({ answersIn: "this_thread" });
    const due = await makeDue(at.id);
    await look();
    await expect(routineOf(at.mira, at, at.id)).resolves.toMatchObject({
      nextAt: due,
      runs: [{ id: old.id, state: "waits" }],
    });
    const back = await at.device.dial();
    (await back.begin()).say(2, stepOf("Nothing is late."));
    // The time is still due, so the next run can begin as soon as this one is done.
    await vi.waitFor(
      async () => {
        const { runs } = await routineOf(at.mira, at, at.id);
        expect(runs.find(({ id }) => id === old.id)?.state).toBe("done");
      },
      { timeout: 40_000, interval: 100 },
    );
  });

  it("is other work also once it works again, so the last time of the routine is not lost", async () => {
    const { at, old } = await continued({
      answersIn: "this_thread",
      when: [onceIn(60), onceIn(120)],
    });
    const { mira, id, thread } = at;
    const back = await at.device.dial();
    const { say: answer } = await back.begin();
    await untilRuns(mira, at, id, ["working"]);
    const due = await bringForward(id);
    await look();
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({
      state: "on",
      nextAt: due,
      runs: [{ id: old.id, state: "working" }],
    });
    answer(2, stepOf("Nothing is late."));
    await untilRun(mira, thread, "complete");
    await look();
    (await back.begin()).say(2, stepOf("Still nothing."));
    await untilRuns(mira, at, id, ["done", "done"]);
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({ state: "finished" });
  });

  it("stays in a thread of its own, and the next one begins beside it", async () => {
    const { at, old } = await continued();
    await comeDue(at.id);
    await untilRuns(at.mira, at, at.id, ["waits", "waits"]);
    const { runs } = await routineOf(at.mira, at, at.id);
    expect(runs[1]?.id).toBe(old.id);
  });
});

describe.concurrent("a routine that someone asks for on their own computer", () => {
  it("waits for that computer, names it only to them, and runs there once it is back", async () => {
    const at = await desk();
    const { mira, jay, id, workspaceId } = at;
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({
      isShared: false,
      computer: { name: "Sam’s MacBook" },
    });
    await at.leave(at.line);
    await comeDue(id);
    const run = await untilLast(mira, at, id, "waits");
    expect(run).toMatchObject({ computer: "Sam’s MacBook", reason: null });
    await untilWaits(mira, run);

    await expect(jay.ask(api.routines.listOfAgent, at.agentOf(), null)).resolves.toEqual([]);
    const inbox = await jay.ask(api.inbox.list, { workspaceId }, null);
    expect(inbox).toMatchObject({ waiting: [], news: [], routines: [] });

    const back = await at.device.dial();
    const { begin, say } = await back.begin();
    expect(JSON.stringify(begin.prompt)).toContain("This is a run of your routine");
    say(2, stepOf("Nothing is late."));
    await expect(untilLast(mira, at, id, "done")).resolves.toMatchObject({
      id: run.id,
      computer: null,
    });
    const { events } = await read(mira, run);
    expect(events.at(-1)).toMatchObject({ kind: "step", text: "Nothing is late." });
    // Both the job that found the computer away and the one that it got then let people go first.
    await expect(
      unrestricted(
        (tx) => tx.$queryRaw`
          SELECT "priority" FROM pgboss.job
          WHERE "name" = 'ask' AND "data"->>'conversationId' = ${run.conversationId}`,
      ),
    ).resolves.toEqual([{ priority: -1 }, { priority: -1 }]);
  });

  it("misses a run whose computer stays away until the next time, and says so once", async () => {
    const at = await desk();
    const { mira, id, workspaceId } = at;
    await at.leave(at.line);
    await comeDue(id, new Date(Date.now() - 2 * 60 * 60_000));
    const old = await untilLast(mira, at, id, "waits");
    await comeDue(id);
    await untilRuns(mira, at, id, ["waits", "missed"]);
    const { runs } = await routineOf(mira, at, id);
    expect(runs[1]).toMatchObject({ id: old.id, computer: "Sam’s MacBook" });
    const { routines } = await mira.ask(api.inbox.list, { workspaceId }, null);
    expect(routines).toMatchObject([
      {
        routine: { id },
        items: [
          {
            kind: "missed",
            because: "away",
            conversationId: old.conversationId,
            computer: "Sam’s MacBook",
          },
        ],
      },
    ]);
    // Only the newer one runs when it comes back.
    const back = await at.device.dial();
    await untilOnline(mira, workspaceId, at.deviceId);
    (await back.begin()).say(2, stepOf("Nothing is late."));
    await untilRuns(mira, at, id, ["done", "missed"]);
    expect(back.heard.filter(({ type }) => type === "begin")).toEqual([]);
  });

  it("misses one that comes back to its thread in the same way, and the newer one waits there", async () => {
    const at = await desk({ answersIn: "this_thread" });
    const { mira, id, thread } = at;
    await at.leave(at.line);
    await comeDue(id, hoursAgo(2));
    await untilLast(mira, at, id, "waits");
    await comeDue(id);
    await untilRuns(mira, at, id, ["waits", "missed"]);
    const { conversationId } = thread;
    await expect(troubleOf(mira, at, id)).resolves.toMatchObject([
      { kind: "missed", because: "away", conversationId, computer: "Sam’s MacBook" },
    ]);
    const back = await at.device.dial();
    (await back.begin()).say(2, stepOf("Nothing is late."));
    await untilRuns(mira, at, id, ["done", "missed"]);
  });

  it("hears once of a plan that is used up, however many runs fail until it works again", async () => {
    const at = await desk();
    const { mira, id } = at;
    const resetsAt = new Date(Date.now() + HOUR_MS).toISOString();
    const failOnce = async () => {
      await runNow(mira, at, id);
      (await at.line.begin()).say(2, { kind: "refused", reason: "limit", resetsAt, isOver: true });
      await untilLast(mira, at, id, "failed");
      return troubleOf(mira, at, id);
    };
    await expect(failOnce()).resolves.toMatchObject([{ kind: "failed" }]);
    await see(mira, at, id);
    // One more than the inbox looks at first.
    for (let count = 1; count <= 10; count += 1) {
      expect(await failOnce()).toEqual([]);
    }
  });

  it("hears of a run that is missed only now, also when a later time was missed before", async () => {
    const at = await desk();
    const { mira, id } = at;
    await at.leave(at.line);
    await comeDue(id, hoursAgo(2));
    const old = await untilLast(mira, at, id, "waits");
    await unrestricted((tx) =>
      tx.routineRun.createMany({
        data: {
          workspaceId: at.workspaceId,
          id: randomUUID(),
          routineId: id,
          dueAt: hoursAgo(1),
          startedBy: "time",
          outcome: { kind: "missed", because: "off" },
          endedAt: new Date(),
        },
      }),
    );
    await expect(troubleOf(mira, at, id)).resolves.toMatchObject([
      { kind: "missed", because: "off", conversationId: null },
    ]);
    await see(mira, at, id);
    await runNow(mira, at, id);
    await untilRuns(mira, at, id, ["waits", "missed", "missed"]);
    await expect(troubleOf(mira, at, id)).resolves.toMatchObject([
      { kind: "missed", because: "away", conversationId: old.conversationId },
    ]);
  });

  it("tells its agent that it runs where its thread does when it comes back to one", async () => {
    const at = await desk({ answersIn: "this_thread" });
    const calls = [{ name: "read_routine", input: { routineId: at.id } }];
    const target = await ask(at.mira, at, calls, { words: "Show tools" });
    await untilRun(at.mira, target, "complete");
    const { events } = await read(at.mira, target);
    const shown = events.findLast(({ kind }) => kind === "step");
    expect(shown).toMatchObject({
      text: expect.stringContaining('"where":"where its thread runs"'),
    });
  });

  it("goes to the workspace when they say so", async () => {
    const at = await desk();
    const { mira, id } = at;
    await tell(mira, at, [save({ routineId: id, name: "Renamed" })]);
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({
      name: "Renamed",
      computer: { name: "Sam’s MacBook" },
    });
    await tell(mira, at, [save({ routineId: id, where: "workspace" })]);
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({ computer: null });
    await comeDue(id);
    await untilLast(mira, at, id, "done");

    const [refused] = await tell(mira, at, [save({ routineId: id, where: "this_computer" })]);
    expect(refused).toMatchObject({ routine: null });
    expect(refused?.text).toContain("does not run on a computer of this person");
  });

  it("suggests one from there like anywhere else, and the added one runs there too", async () => {
    const at = await desk();
    const { mira, workspaceId, thread, line } = at;
    await say(mira, thread, "Which deals are quiet?");
    const turn = await line.begin();
    const input = { name: "Quiet deals", instruction: PLAIN, when: [WEEKLY] };
    turn.say(2, stepOf("", { callId: "b", tool: "suggest_routine", input }));
    await line.next("result");
    turn.say(3, stepOf("Two of them."));
    await untilRun(mira, thread, "complete");
    const suggestions = await mira.ask(api.routines.listSuggestions, { workspaceId }, null);
    expect(suggestions).toMatchObject([
      { state: "open", conversationId: thread.conversationId, content: { name: "Quiet deals" } },
    ]);
    const [idea] = suggestions;
    if (!idea) {
      throw new Error("The agent did not suggest it");
    }
    const { id, agent, content } = idea;
    const { answersHere: _, ...choices } = content;
    await mira.ask(api.routines.create, { workspaceId }, { ...choices, id, agentId: agent.id });
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({
      computer: { name: "Sam’s MacBook" },
    });
  });

  it("never shows others that computer or its plan, also when someone wants it for everyone", async () => {
    const at = await desk();
    const { mira, jay, id, workspaceId, deviceId } = at;
    await mira.ask(api.devices.disconnect, { workspaceId, deviceId }, null);
    await comeDue(id);
    await untilLast(mira, at, id, "failed");
    const [refused] = await tell(mira, at, [save({ routineId: id, who: "everyone" })]);
    expect(refused).toMatchObject({ routine: null });
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({ isShared: false });
    await expect(
      outcome(jay.call(api.routines.read, { workspaceId, routineId: id }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
  });

  it("fails and says why once that computer is disconnected, and costs the workspace nothing", async () => {
    const at = await desk();
    const { mira, id, workspaceId, deviceId } = at;
    await mira.ask(api.devices.disconnect, { workspaceId, deviceId }, null);
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({ computer: { name: null } });
    await comeDue(id);
    await expect(untilLast(mira, at, id, "failed")).resolves.toMatchObject({
      reason: "model_removed",
    });
  });
});
