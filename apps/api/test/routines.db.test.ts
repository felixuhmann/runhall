import { randomUUID } from "node:crypto";
import { endpoints, nextTime } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  browser,
  holdAnswer,
  outcome,
  problem,
  read,
  requestsAbout,
  say,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import {
  addRoutine,
  changeTo,
  comeDue,
  doing,
  FRIDAY,
  look,
  makeDue,
  office,
  PLAIN,
  routineOf,
  untilLast,
} from "./routines.ts";
import { listOf, threadOf } from "./threads.ts";

beforeAll(async () => {
  await work();
  await work();
});

const flag = { name: "flag_result", input: { line: "The figures are ready" } };
const question = {
  name: "ask_person",
  input: { questions: [{ question: "Which month?", choices: [] }] },
};
const runsOf = (routineId: string) =>
  unrestricted((tx) => tx.routineRun.findMany({ where: { routineId }, orderBy: { dueAt: "asc" } }));
const listed = async (
  who: Awaited<ReturnType<typeof office>>["mira"],
  at: { workspaceId: string; agentId: string },
) => (await listOf(who, at, "active")).conversations.map(({ id }) => id);

describe.concurrent("the clock", () => {
  it("starts a routine at its time in a thread of its own, and moves to the next time", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at);
    const dueAt = await comeDue(id);
    const run = await untilLast(at.mira, at, id, "done");
    expect(run).toMatchObject({ dueAt, startedBy: "time" });

    const { nextAt, state } = await routineOf(at.mira, at, id);
    expect(state).toBe("on");
    expect(nextAt).toBe(nextTime([FRIDAY], new Date()).toISOString());
    const { events } = await read(at.mira, run);
    await expect(threadOf(at.mira, run)).resolves.toMatchObject({
      title: "Weekly summary",
      routine: { id, name: "Weekly summary" },
    });
    expect(events.map(({ kind }) => kind)).toEqual(["routine", "step"]);
    expect(events[0]).toMatchObject({ text: PLAIN, at: dueAt, startedBy: "time" });
  });

  it("starts nothing before its time", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at);
    const { nextAt } = await routineOf(at.mira, at, id);
    await look();
    await expect(runsOf(id)).resolves.toEqual([]);
    expect((await routineOf(at.mira, at, id)).nextAt).toBe(nextAt);
  });

  it("gives a time one run, however many workers look at it", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at);
    await makeDue(id);
    const now = new Date();
    await Promise.all(Array.from({ length: 8 }, () => look(now)));
    await untilLast(at.mira, at, id, "done");
    await expect(runsOf(id)).resolves.toHaveLength(1);
  });

  it("runs once after a long pause of all workers, however many times passed", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at, {
      when: [{ ...FRIDAY, times: { every: 15, from: "00:00", to: "23:45" } }],
    });
    await makeDue(id, new Date(Date.now() - 21 * 24 * 60 * 60 * 1000));
    await look();
    await look();
    await untilLast(at.mira, at, id, "done");
    await expect(runsOf(id)).resolves.toHaveLength(1);
    const { nextAt } = await routineOf(at.mira, at, id);
    expect(Date.parse(nextAt ?? "")).toBeGreaterThan(Date.now());
  });

  it("skips a time while the last run still works", async () => {
    const at = await office();
    const words = `Slowly ${randomUUID()}.`;
    const id = await addRoutine(at.mira, at, { instruction: words });
    const held = holdAnswer(words);
    await comeDue(id);
    await untilLast(at.mira, at, id, "working");
    await comeDue(id);
    await expect(runsOf(id)).resolves.toHaveLength(1);
    expect(Date.parse((await routineOf(at.mira, at, id)).nextAt ?? "")).toBeGreaterThan(Date.now());

    held.release();
    await untilLast(at.mira, at, id, "done");
    await comeDue(id);
    await vi.waitFor(async () => expect(await runsOf(id)).toHaveLength(2));
  });

  it("tells the next run what the last one answered", async () => {
    const at = await office();
    const words = `Count ${randomUUID()}.`;
    const id = await addRoutine(at.mira, at, { instruction: words });
    await comeDue(id);
    await untilLast(at.mira, at, id, "done");
    await comeDue(id);
    await vi.waitFor(async () => expect(await runsOf(id)).toHaveLength(2));
    const run = await untilLast(at.mira, at, id, "done");
    const heard = requestsAbout(words)
      .map(({ body }) => JSON.stringify(body))
      .filter((body) => body.includes("This is a run of your routine"));
    expect(heard).toHaveLength(2);
    expect(heard[0]).toContain("It is the first run.");
    expect(heard[1]).toContain(String.raw`It answered:\nNothing is late.`);
    expect(heard[1]).toContain("Nobody is watching this thread");
    expect(run.startedBy).toBe("time");
  });

  it("says when it last looked", async () => {
    const visitor = browser();
    const at = new Date(Date.now() + 1000);
    await look(at);
    const { clockAt } = await visitor.ask(endpoints.health, {}, null);
    expect(Date.parse(clockAt ?? "")).toBeGreaterThanOrEqual(at.getTime());
  });

  it("lets the questions of people go first", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at);
    await comeDue(id);
    const byTime = await untilLast(at.mira, at, id, "done");
    const routineId = await at.mira.ask(
      endpoints.startRoutine,
      { workspaceId: at.workspaceId, routineId: id },
      { runId: randomUUID() },
    );
    const byHand = routineId.runs[0];
    const priorities = await unrestricted(
      (tx) => tx.$queryRaw<Array<{ id: string; priority: number }>>`
        SELECT data->>'conversationId' AS "id", priority FROM pgboss.job
        WHERE name = 'ask' AND data->>'conversationId' IN (${byTime.conversationId}, ${byHand?.conversationId})`,
    );
    expect(Object.fromEntries(priorities.map(({ id: of, priority }) => [of, priority]))).toEqual({
      [byTime.conversationId]: -1,
      [byHand?.conversationId ?? ""]: 0,
    });
  });
});

describe.concurrent("a person", () => {
  it("pauses a routine and resumes it at its next time, without the times that passed", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at);
    const paused = await changeTo(at.mira, at, id, "pause");
    expect(paused).toMatchObject({ state: "paused", nextAt: null });
    await look();
    const resumed = await changeTo(at.mira, at, id, "resume");
    expect(resumed).toMatchObject({
      state: "on",
      nextAt: nextTime([FRIDAY], new Date()).toISOString(),
      runs: [],
    });
    await look();
    await expect(runsOf(id)).resolves.toEqual([]);
  });

  it("runs it now without changing its times, once for each click", async () => {
    const at = await office();
    const words = `By hand ${randomUUID()}.`;
    const id = await addRoutine(at.mira, at, { instruction: words });
    const held = holdAnswer(words);
    const target = { workspaceId: at.workspaceId, routineId: id };
    const { nextAt } = await routineOf(at.mira, at, id);
    const runId = randomUUID();
    const first = await at.mira.ask(endpoints.startRoutine, target, { runId });
    const again = await at.mira.ask(endpoints.startRoutine, target, { runId });
    expect(first).toMatchObject({ nextAt, runs: [{ id: runId, startedBy: "hand" }] });
    expect(again.runs).toHaveLength(1);
    const second = at.mira.call(endpoints.startRoutine, target, { runId: randomUUID() });
    await expect(outcome(second)).resolves.toEqual(problem(409, "already_running"));
    held.release();
    await untilLast(at.mira, at, id, "done");
  });

  it("deletes one, which ends its run and leaves the thread", async () => {
    const at = await office();
    const words = `Until deleted ${randomUUID()}.`;
    const id = await addRoutine(at.mira, at, { instruction: words });
    const held = holdAnswer(words);
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "working");
    const target = { workspaceId: at.workspaceId, routineId: id };
    await at.mira.ask(endpoints.deleteRoutine, target, null);
    await at.mira.ask(endpoints.deleteRoutine, target, null);
    await expect(outcome(at.mira.call(endpoints.routine, target, null))).resolves.toEqual(
      problem(404, "not_found"),
    );
    const left = await read(at.mira, run);
    expect(left.run.status).toBe("stopped");
    await expect(threadOf(at.mira, run)).resolves.toMatchObject({ routine: null });
    held.release();
  });

  it("continues the work in the thread of a run, which stays done", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at);
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "done");
    await say(at.mira, run, "And the budget? Continue.");
    await untilRun(at.mira, run, "complete");
    expect((await routineOf(at.mira, at, id)).runs).toMatchObject([{ id: run.id, state: "done" }]);
    await expect(listed(at.mira, at)).resolves.toContain(run.conversationId);
  });
});

describe.concurrent("the thread of a run", () => {
  it("stays out of the list until its agent has something to say", async () => {
    const at = await office();
    const quiet = await addRoutine(at.mira, at);
    const loud = await addRoutine(at.mira, at, { name: "Figures", instruction: doing(flag) });
    await comeDue(quiet);
    await comeDue(loud);
    const [silent, said] = [
      await untilLast(at.mira, at, quiet, "done"),
      await untilLast(at.mira, at, loud, "done"),
    ];
    const ids = await listed(at.mira, at);
    expect(ids).toContain(said.conversationId);
    expect(ids).not.toContain(silent.conversationId);
    const { counts } = await listOf(at.mira, at, "active");
    expect(counts.active).toBe(ids.length);
    const inbox = await at.mira.ask(endpoints.inbox, { workspaceId: at.workspaceId }, null);
    expect(JSON.stringify(inbox)).toContain("The figures are ready");
  });

  it("waits for a person in the list, and the next time is skipped meanwhile", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at, { instruction: doing(question) });
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "waits");
    await expect(listed(at.mira, at)).resolves.toContain(run.conversationId);
    await comeDue(id);
    await expect(runsOf(id)).resolves.toHaveLength(1);
  });
});

describe.concurrent("who sees a routine", () => {
  it("is only the person who asked in a private thread", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "done");
    const target = { workspaceId: at.workspaceId, routineId: id };
    await expect(at.mira.ask(endpoints.agentRoutines, at.agentOf(), null)).resolves.toEqual([]);
    for (const call of [
      at.mira.call(endpoints.routine, target, null),
      at.mira.call(endpoints.changeRoutine, target, { change: "pause" }),
      at.mira.call(endpoints.startRoutine, target, { runId: randomUUID() }),
      at.mira.call(endpoints.conversation, run, null),
    ]) {
      await expect(outcome(call)).resolves.toEqual(problem(404, "not_found"));
    }
    await at.mira.ask(endpoints.deleteRoutine, target, null);
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ id, isShared: false });
  });

  it("is everyone with access to its agent once it is for everyone, and the asker owns its threads", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at, { who: "everyone" });
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "done");
    await expect(at.mira.ask(endpoints.agentRoutines, at.agentOf(), null)).resolves.toMatchObject([
      { id, isShared: true },
    ]);
    const { owners } = await threadOf(at.mira, run);
    expect(owners.map(({ userId }) => userId)).toEqual([at.jay.id]);
  });
});

const left = async (id: string) => ({
  routines: await unrestricted((tx) => tx.routine.count({ where: { id } })),
  runs: (await runsOf(id)).length,
});

describe.concurrent("a routine goes with", () => {
  it("its agent", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at, { who: "everyone" });
    await comeDue(id);
    await untilLast(at.jay, at, id, "done");
    await at.mira.ask(endpoints.deleteAgent, at.agentOf(), null);
    await expect(left(id)).resolves.toEqual({ routines: 0, runs: 0 });
  });

  it("the person it is for, and one for everyone goes on without them", async () => {
    const at = await office();
    const own = await addRoutine(at.jay, at);
    const everyones = await addRoutine(at.jay, at, { name: "Shared", who: "everyone" });
    const target = { workspaceId: at.workspaceId, userId: at.jay.id };
    await at.mira.ask(endpoints.removeMember, target, null);
    await expect(left(own)).resolves.toEqual({ routines: 0, runs: 0 });

    await comeDue(everyones);
    const run = await untilLast(at.mira, at, everyones, "done");
    const { runs } = await stored(at.workspaceId);
    expect(runs.find(({ id }) => id === run.id)?.forId).toBe(at.mira.id);
    const { owners } = await threadOf(at.mira, run);
    expect(owners.map(({ userId }) => userId)).not.toContain(at.jay.id);
  });

  it("the share of a private agent", async () => {
    const at = await office();
    const agentId = await at.hire("Alfred", "private");
    const place = { workspaceId: at.workspaceId, agentId };
    await at.mira.ask(endpoints.shareAgent, place, { userIds: [at.jay.id] });
    const [mine, theirs] = [await addRoutine(at.mira, place), await addRoutine(at.jay, place)];
    await at.mira.ask(endpoints.stopSharingAgent, { ...place, userId: at.jay.id }, null);
    await expect(left(theirs)).resolves.toEqual({ routines: 0, runs: 0 });
    await expect(left(mine)).resolves.toEqual({ routines: 1, runs: 0 });
  });

  it("nobody who only lost the role for its agent, but it does not run for them", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    const roleId = randomUUID();
    const role = { name: "Sales", unrestricted: false, memberIds: [] };
    await at.mira.ask(endpoints.saveReadRole, { workspaceId: at.workspaceId, roleId }, role);
    const none = { reads: [], edits: [] };
    await at.mira.ask(endpoints.setAgentRoles, at.agentOf(), {
      base: none,
      reads: [roleId],
      edits: [],
    });
    await comeDue(id);
    await expect(left(id)).resolves.toEqual({ routines: 1, runs: 0 });
    await at.mira.ask(endpoints.setAgentRoles, at.agentOf(), {
      base: { reads: [roleId], edits: [] },
      ...none,
    });
    await comeDue(id);
    await untilLast(at.jay, at, id, "done");
  });
});
