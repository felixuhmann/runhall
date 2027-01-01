import { randomUUID } from "node:crypto";
import { api, nextTime } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  browser,
  holdAnswer,
  outcome,
  problem,
  read,
  requestsAbout,
  say,
  startApp,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import {
  addRoutine,
  allow,
  askFirst,
  cardOf,
  changeTo,
  comeDue,
  daily,
  doing,
  heard,
  WEEKLY,
  look,
  makeDue,
  office,
  page,
  PLAIN,
  routineOf,
  runNow,
  save,
  tell,
  untilLast,
  untilRuns,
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
/** An instruction whose run hands over one task. */
const handing = (title: string, task: string) =>
  doing({ name: "delegate", input: { tasks: [{ title, task }] } });
const runsOf = (routineId: string) =>
  unrestricted((tx) => tx.routineRun.findMany({ where: { routineId }, orderBy: { dueAt: "asc" } }));
const listed = async (
  who: Awaited<ReturnType<typeof office>>["mira"],
  at: { workspaceId: string; agentId: string },
) => (await listOf(who, at, "active")).conversations.map(({ id }) => id);

/** The workers of this file look too, so these times are ahead of theirs. */
const ahead = (minutes: number) => new Date(Date.now() + minutes * 60_000);

describe.concurrent("the clock", () => {
  it("starts a routine at its time in a thread of its own, and moves to the next time", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at);
    const dueAt = await comeDue(id);
    const run = await untilLast(at.mira, at, id, "done");
    expect(run).toMatchObject({ dueAt, startedBy: "time" });

    const { nextAt, state } = await routineOf(at.mira, at, id);
    expect(state).toBe("on");
    expect(nextAt).toBe(nextTime([WEEKLY], new Date())?.toISOString());
    const { events } = await read(at.mira, run);
    await expect(threadOf(at.mira, run)).resolves.toMatchObject({
      title: "Weekly summary",
      routine: { id, name: "Weekly summary" },
    });
    expect(events.map(({ kind }) => kind)).toEqual(["routine", "step"]);
    expect(events[0]).toMatchObject({ text: PLAIN, at: dueAt, startedBy: "time" });
  });

  it("leaves out a time less than 15 minutes after the one that came", async () => {
    const at = await office();
    const soon = new Date(Date.now() + 5 * 60_000).toISOString().slice(0, 16);
    const id = await addRoutine(at.mira, at, { when: [daily(soon.slice(11))] });
    expect((await routineOf(at.mira, at, id)).nextAt).toBe(`${soon}:00.000Z`);
    await comeDue(id);
    const tomorrow = new Date(Date.parse(`${soon}Z`) + 24 * 60 * 60_000);
    expect((await routineOf(at.mira, at, id)).nextAt).toBe(tomorrow.toISOString());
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
      when: [{ ...daily("00:00"), times: { every: 15, from: "00:00", to: "23:45" } }],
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
    await untilRuns(at.mira, at, id, ["skipped", "working"]);
    expect(Date.parse((await routineOf(at.mira, at, id)).nextAt ?? "")).toBeGreaterThan(Date.now());

    held.release();
    await untilRuns(at.mira, at, id, ["skipped", "done"]);
    await comeDue(id);
    await untilRuns(at.mira, at, id, ["done", "skipped", "done"]);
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

  it.each(["resumed", "renamed"])(
    "leaves out a time less than 15 minutes after the last one also when it is %s",
    async (change) => {
      const at = await office();
      const last = new Date(Date.now() - 60_000);
      last.setUTCSeconds(0, 0);
      const when = [last, new Date(last.getTime() + 6 * 60_000)].map((time) =>
        daily(time.toISOString().slice(11, 16)),
      );
      const id = await addRoutine(at.mira, at, { when });
      await comeDue(id, last);
      if (change === "resumed") {
        await changeTo(at.mira, at, id, "pause");
        await changeTo(at.mira, at, id, "resume");
      } else {
        await tell(at.mira, at, [save({ routineId: id, name: "Renamed" })]);
      }
      const tomorrow = new Date(last.getTime() + 24 * 60 * 60_000);
      expect((await routineOf(at.mira, at, id)).nextAt).toBe(tomorrow.toISOString());
    },
  );

  it("counts a time that already ran as done when clocks go back", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    await comeDue(id);
    await untilLast(at.jay, at, id, "done");
    // The clock was days ahead when it ran.
    const first = nextTime([WEEKLY], new Date()) ?? new Date(0);
    await unrestricted((tx) =>
      tx.routineRun.updateMany({ where: { routineId: id }, data: { dueAt: first } }),
    );
    const following = nextTime([WEEKLY], first)?.toISOString();
    await changeTo(at.jay, at, id, "pause");
    await expect(changeTo(at.jay, at, id, "resume")).resolves.toMatchObject({ nextAt: following });
  });

  it("starts the others when one always fails, however long that one waits", async () => {
    const at = await office();
    const broken = await addRoutine(at.mira, at, { name: "Broken" });
    const good = await addRoutine(at.mira, at, { name: "Good" });
    await makeDue(broken, new Date(Date.now() - 60 * 60_000));
    await unrestricted((tx) =>
      tx.routine.updateMany({ where: { id: broken }, data: { when: "never" } }),
    );
    await makeDue(good);
    await look();
    await vi.waitFor(async () => expect(await runsOf(good)).toHaveLength(1));
    await expect(runsOf(broken)).resolves.toEqual([]);
    await unrestricted((tx) => tx.routine.deleteMany({ where: { id: broken } }));
  });
});

// One after the other, because all tests of this file share the last look.
describe("the last look", () => {
  it("only moves forward, also when a slower worker ends later", async () => {
    const late = ahead(2);
    await look(late);
    await look(ahead(1));
    const { clockAt } = await unrestricted((tx) => tx.installation.findFirstOrThrow());
    expect(clockAt?.getTime()).toBeGreaterThanOrEqual(late.getTime());
  });

  it("is read once for many who ask", async () => {
    const visitor = browser(startApp());
    const asked = async () =>
      Date.parse((await visitor.ask(api.health.read, {}, null)).clockAt ?? "");
    const [one, two] = [ahead(3).getTime(), ahead(4).getTime()];
    await look(new Date(one));
    const first = await asked();
    expect(first).toBeGreaterThanOrEqual(one);
    await look(new Date(two));
    const others = await Promise.all(Array.from({ length: 20 }, asked));
    expect(new Set(others)).toEqual(new Set([first]));
    await vi.waitFor(async () => expect(await asked()).toBeGreaterThanOrEqual(two), {
      timeout: 15_000,
      interval: 500,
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
      nextAt: nextTime([WEEKLY], new Date())?.toISOString(),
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
    const first = await at.mira.ask(api.routines.start, target, { runId });
    const again = await at.mira.ask(api.routines.start, target, { runId });
    expect(first).toMatchObject({ nextAt, runs: [{ id: runId, startedBy: "hand" }] });
    expect(again.runs).toHaveLength(1);
    const second = at.mira.call(api.routines.start, target, { runId: randomUUID() });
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
    await at.mira.ask(api.routines.trash, target, null);
    await at.mira.ask(api.routines.trash, target, null);
    await expect(outcome(at.mira.call(api.routines.read, target, null))).resolves.toEqual(
      problem(404, "not_found"),
    );
    const left = await read(at.mira, run);
    expect(left.run.status).toBe("stopped");
    await expect(threadOf(at.mira, run)).resolves.toMatchObject({ routine: null });
    held.release();
  });

  it("ends every run under way by deleting it, not only those that a routine shows", async () => {
    const at = await office();
    const words = `Until all end ${randomUUID()}.`;
    const id = await addRoutine(at.jay, at, { instruction: words });
    const held = holdAnswer(words);
    await comeDue(id);
    const old = await untilLast(at.jay, at, id, "working");
    const other = await addRoutine(at.jay, at, { name: "Newer" });
    for (let count = 0; count < 5; count += 1) {
      await runNow(at.jay, at, other);
      await untilLast(at.jay, at, other, "done");
    }
    // Five newer runs that are done push the one that works out of what is shown.
    await unrestricted(
      (tx) =>
        tx.$executeRaw`UPDATE "routine_run" SET "routine_id" = ${id}::uuid WHERE "routine_id" = ${other}::uuid`,
    );
    await untilRuns(at.jay, at, id, ["done", "done", "done", "done", "done"]);
    const target = { workspaceId: at.workspaceId, routineId: id };
    await at.jay.ask(api.routines.trash, target, null);
    expect((await read(at.jay, old)).run.status).toBe("stopped");
    held.release();
  });

  it("ends the run of someone else too when the routine is for everyone", async () => {
    const at = await office();
    const words = `Asked by Jay ${randomUUID()}.`;
    const id = await addRoutine(at.jay, at, { instruction: words, who: "everyone" });
    const held = holdAnswer(words);
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "working");
    const target = { workspaceId: at.workspaceId, routineId: id };
    await at.mira.ask(api.routines.trash, target, null);
    expect((await read(at.jay, run)).run.status).toBe("stopped");
    held.release();
  });

  it("ends the tasks of a run too that has answered", async () => {
    const at = await office();
    const words = `Task below ${randomUUID()}.`;
    const held = holdAnswer(words, "task");
    const id = await addRoutine(at.mira, at, { instruction: handing("Long", words) });
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "working");
    await untilRun(at.mira, run, "complete");
    const target = { workspaceId: at.workspaceId, routineId: id };
    await at.mira.ask(api.routines.trash, target, null);
    expect((await read(at.mira, run)).tasks).toMatchObject([{ state: "stopped" }]);
    held.release();
  });

  it("leaves the tasks of a run to whoever wrote in its thread, their own and those before", async () => {
    const at = await office();
    const [first, second] = [`For the routine ${randomUUID()}.`, `For Mira ${randomUUID()}.`];
    const held = [holdAnswer(first, "task"), holdAnswer(second, "task")];
    const id = await addRoutine(at.mira, at, { instruction: handing("Routine", first) });
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "working");
    await untilRun(at.mira, run, "complete");
    await say(at.mira, run, handing("Mira", second));
    await vi.waitFor(async () => expect((await read(at.mira, run)).tasks).toHaveLength(2));
    await untilRun(at.mira, run, "complete");
    const target = { workspaceId: at.workspaceId, routineId: id };
    await at.mira.ask(api.routines.trash, target, null);
    expect((await read(at.mira, run)).tasks).toMatchObject([
      { title: "Routine", state: "working" },
      { title: "Mira", state: "working" },
    ]);
    await expect(listed(at.mira, at)).resolves.toContain(run.conversationId);
    for (const { release } of held) {
      release();
    }
  });

  it("leaves a run that works to whoever wrote in its thread, or answered its question", async () => {
    const at = await office();
    const words = `Look ${randomUUID()}.`;
    const id = await addRoutine(at.mira, at, { instruction: words });
    const held = holdAnswer(words);
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "working");
    await say(at.mira, run, "And the budget? Continue.");

    const other = await addRoutine(at.mira, at, { name: "Other", instruction: doing(question) });
    await comeDue(other);
    const asked = await untilLast(at.mira, at, other, "waits");
    const month = `May ${randomUUID()}`;
    const answered = holdAnswer(month);
    const requestId = (await read(at.mira, asked)).requests[0]?.id ?? "";
    await at.mira.ask(
      api.requests.decide,
      { workspaceId: at.workspaceId, requestId },
      { decision: "answer", answers: [month] },
    );
    await answered.entered;

    for (const routineId of [id, other]) {
      const target = { workspaceId: at.workspaceId, routineId };
      await at.mira.ask(api.routines.trash, target, null);
    }
    for (const thread of [run, asked]) {
      expect((await read(at.mira, thread)).run.status).toBe("running");
    }
    held.release();
    answered.release();
  });

  it("leaves a run to whoever answered the question of its task", async () => {
    const at = await office();
    const task = `Task now.\nCalls: ${JSON.stringify([question])}`;
    const tasks = [{ title: "Ask", task }];
    const id = await addRoutine(at.mira, at, {
      instruction: doing({ name: "delegate", input: { tasks } }),
    });
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "waits");
    const month = `June ${randomUUID()}`;
    const answered = holdAnswer(month);
    const requestId = (await read(at.mira, run)).requests[0]?.id ?? "";
    await at.mira.ask(
      api.requests.decide,
      { workspaceId: at.workspaceId, requestId },
      { decision: "answer", answers: [month] },
    );
    await answered.entered;
    const target = { workspaceId: at.workspaceId, routineId: id };
    await at.mira.ask(api.routines.trash, target, null);
    expect((await read(at.mira, run)).tasks.map(({ state }) => state)).toEqual(["working"]);
    answered.release();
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
    const inbox = await at.mira.ask(api.inbox.list, { workspaceId: at.workspaceId }, null);
    expect(JSON.stringify(inbox)).toContain("The figures are ready");
  });

  it("is not found by people until then, nor are its tasks, and agents find it", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at, {
      name: "Heron",
      instruction: handing("Osprey", PLAIN),
      who: "everyone",
    });
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "done");
    const [task] = (await read(at.mira, run)).tasks;
    const find = async (query: string) =>
      (await at.mira.ask(api.search.find, { workspaceId: at.workspaceId }, { query })).threads.map(
        (thread) => thread.id,
      );
    // The thread that asked for the routine has both words too.
    const asked = [expect.any(String)];
    await expect(find("heron")).resolves.toEqual(asked);
    await expect(find("osprey")).resolves.toEqual(asked);
    const calls = [{ name: "find_threads", input: { query: "heron" } }];
    await expect(heard(at.mira, at, calls)).resolves.toContain(run.conversationId);

    await say(at.mira, run, "And the budget?");
    await untilRun(at.mira, run, "complete");
    await expect(find("heron")).resolves.toContain(run.conversationId);
    await expect(find("osprey")).resolves.toContain(task?.conversationId);
  });

  it("waits for a person in the list", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at, { instruction: doing(question) });
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "waits");
    await expect(listed(at.mira, at)).resolves.toContain(run.conversationId);
  });
});

/** The place in the queue of each job of this thread, the oldest first. Those of people have 0. */
const prioritiesOf = async ({ conversationId }: { conversationId: string }) =>
  (
    await unrestricted(
      (tx) => tx.$queryRaw<Array<{ priority: number }>>`
        SELECT "priority" FROM pgboss.job WHERE "name" = 'ask' AND "data"->>'conversationId' = ${conversationId}
        ORDER BY "created_on"`,
    )
  ).map(({ priority }) => priority);

describe.concurrent("people go first", () => {
  it("before a run, its tasks and what it does after them, until a person joins", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at, { instruction: handing("Count", PLAIN) });
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "done");
    const taskOf = async (index: number) => ({
      conversationId: (await read(at.mira, run)).tasks[index]?.conversationId ?? "",
    });
    await expect(prioritiesOf(run)).resolves.toEqual([-1, -1]);
    await expect(prioritiesOf(await taskOf(0))).resolves.toEqual([-1]);

    await say(at.mira, run, handing("Count again", PLAIN));
    await vi.waitFor(
      async () => {
        await expect(prioritiesOf(run)).resolves.toEqual([-1, -1, 0, 0]);
      },
      { timeout: 40_000, interval: 100 },
    );
    await expect(prioritiesOf(await taskOf(1))).resolves.toEqual([0]);
  });

  it("and so does what a person allowed or started by hand", async () => {
    const at = await office();
    await askFirst(at, "write_page");
    const id = await addRoutine(at.mira, at);
    await unrestricted((tx) =>
      tx.routine.updateMany({ where: { id }, data: { instruction: doing(page("Plan")) } }),
    );
    await runNow(at.mira, at, id);
    const run = await untilLast(at.mira, at, id, "waits");
    await allow(at.mira, at, (await cardOf(at.mira, run)).id);
    await untilLast(at.mira, at, id, "done");
    await expect(prioritiesOf(run)).resolves.toEqual([0, 0]);
  });
});

describe.concurrent("who sees a routine", () => {
  it("is only the person who asked in a private thread", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "done");
    const target = { workspaceId: at.workspaceId, routineId: id };
    await expect(at.mira.ask(api.routines.listOfAgent, at.agentOf(), null)).resolves.toEqual([]);
    for (const call of [
      at.mira.call(api.routines.read, target, null),
      at.mira.call(api.routines.change, target, { change: "pause" }),
      at.mira.call(api.routines.start, target, { runId: randomUUID() }),
      at.mira.call(
        api.conversations.read,
        { workspaceId: at.workspaceId, conversationId: run.conversationId },
        null,
      ),
    ]) {
      await expect(outcome(call)).resolves.toEqual(problem(404, "not_found"));
    }
    await at.mira.ask(api.routines.trash, target, null);
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ id, isShared: false });
  });

  it("is everyone with access to its agent once it is for everyone, and the asker owns its threads", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at, { who: "everyone" });
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "done");
    await expect(at.mira.ask(api.routines.listOfAgent, at.agentOf(), null)).resolves.toMatchObject([
      { id, isShared: true },
    ]);
    const { owners } = await threadOf(at.mira, run);
    expect(owners.map(({ userId }) => userId)).toEqual([at.jay.id]);
  });
});

it("a card of a task below a run brings the thread of the run into the list, where it shows", async () => {
  const at = await office();
  const task = `Task now.\nCalls: ${JSON.stringify([question])}`;
  const delegate = { name: "delegate", input: { tasks: [{ title: "Ask", task }] } };
  const id = await addRoutine(at.mira, at, { instruction: doing(delegate) });
  await comeDue(id);
  const run = await untilLast(at.mira, at, id, "waits");
  expect((await read(at.mira, run)).requests).toMatchObject([{ state: "open" }]);
  await expect(listed(at.mira, at)).resolves.toContain(run.conversationId);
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
    await at.mira.ask(api.agents.delete, at.agentOf(), null);
    await expect(left(id)).resolves.toEqual({ routines: 0, runs: 0 });
  });

  it("the person it is for, and one for everyone goes on without them", async () => {
    const at = await office();
    const own = await addRoutine(at.jay, at);
    const everyones = await addRoutine(at.jay, at, { name: "Shared", who: "everyone" });
    const target = { workspaceId: at.workspaceId, userId: at.jay.id };
    await at.mira.ask(api.people.remove, target, null);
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
    await at.mira.ask(api.agents.share, place, { userIds: [at.jay.id] });
    const [mine, theirs] = [await addRoutine(at.mira, place), await addRoutine(at.jay, place)];
    await at.mira.ask(api.agents.stopSharing, { ...place, userId: at.jay.id }, null);
    await expect(left(theirs)).resolves.toEqual({ routines: 0, runs: 0 });
    await expect(left(mine)).resolves.toEqual({ routines: 1, runs: 0 });
  });

  it("nobody who only lost the role for its agent, but it does not run for them", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    const roleId = randomUUID();
    const role = { name: "Sales", unrestricted: false, memberIds: [] };
    await at.mira.ask(api.people.saveReadRole, { workspaceId: at.workspaceId, roleId }, role);
    const none = { reads: [], edits: [] };
    await at.mira.ask(api.agents.setRoles, at.agentOf(), {
      base: none,
      reads: [roleId],
      edits: [],
    });
    await comeDue(id);
    await expect(left(id)).resolves.toEqual({ routines: 1, runs: 0 });
    await at.mira.ask(api.agents.setRoles, at.agentOf(), {
      base: { reads: [roleId], edits: [] },
      ...none,
    });
    await comeDue(id);
    await untilLast(at.jay, at, id, "done");
  });
});
