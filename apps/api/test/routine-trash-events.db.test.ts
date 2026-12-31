import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
  addIssue,
  holdAnswer,
  outcome,
  problem,
  say,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import {
  addFor,
  allLookedAt,
  askToComeBack,
  cardOf,
  changeTo,
  doing,
  hoursAgo,
  look,
  noteContact,
  office,
  on,
  question,
  remove,
  routineOf,
  saved,
  starts,
  troubleOf,
  untilRuns,
  waitingFor,
} from "./routines.ts";
import type { Office } from "./routines.ts";
import { threadOf } from "./threads.ts";

beforeAll(async () => {
  await work();
  await work();
});

const restore = (who: Person, { workspaceId }: Office, routineId: string) =>
  who.ask(endpoints.restoreRoutine, { workspaceId, routineId }, null);
const rowOf = (id: string) => unrestricted((tx) => tx.routine.findFirstOrThrow({ where: { id } }));
const addLabel = (at: Office, name: string) =>
  at.mira.ask(endpoints.createLabel, { workspaceId: at.workspaceId }, { id: randomUUID(), name });
const deleteLabel = (at: Office, labelId: string) =>
  at.mira.ask(endpoints.deleteLabel, { workspaceId: at.workspaceId, labelId }, null);

describe.concurrent("a routine in Trash that waits for events", () => {
  it("hears nothing of what happened before, meanwhile or until it is on again", async () => {
    const at = await office();
    const id = await addFor(at.jay, at, [on("contact_added")]);
    // It is on for longer, and another one keeps the database noting what happens.
    const other = await addFor(at.jay, at, [on("contact_added")]);
    await unrestricted((tx) =>
      tx.routine.updateMany({
        where: { workspaceId: at.workspaceId },
        data: { listensSince: hoursAgo(3) },
      }),
    );
    const before = hoursAgo(2);
    await remove(at.jay, at, id);
    await expect(rowOf(id)).resolves.toMatchObject({ state: "paused", nextAt: null });
    const meanwhile = new Date();
    await unrestricted(async (tx) => {
      await noteContact(tx, at, before);
      await noteContact(tx, at, meanwhile);
    });
    await expect(starts(at, other)).resolves.toHaveLength(2);
    await expect(saved(id)).resolves.toEqual([]);

    await expect(restore(at.jay, at, id)).resolves.toMatchObject({ state: "paused", nextAt: null });
    const restored = new Date();
    await unrestricted((tx) => noteContact(tx, at, restored));
    await expect(starts(at, id)).resolves.toEqual([]);
    await expect(changeTo(at.jay, at, id, "resume")).resolves.toMatchObject({
      state: "on",
      nextAt: null,
    });
    expect((await rowOf(id)).listensSince.getTime()).toBeGreaterThan(restored.getTime());
    // A worker that was away looks at all of it only now.
    await unrestricted(async (tx) => {
      for (const moment of [before, meanwhile, restored]) {
        await noteContact(tx, at, moment);
      }
    });
    await expect(starts(at, id)).resolves.toEqual([]);
    await unrestricted((tx) => noteContact(tx, at, new Date()));
    await expect(starts(at, id)).resolves.toHaveLength(1);
  });

  it.each([
    ["stays there", false],
    ["is on again before the thread is free", true],
  ])("forgets what waited for a busy thread when it %s", async (_, isBack) => {
    const at = await office();
    const { id, target } = await askToComeBack(at.jay, at, {
      when: [{ on: "event", event: "issue_added", only: {} }],
      answersIn: "this_thread",
    });
    const words = `Answer slowly ${randomUUID()}.`;
    const held = holdAnswer(words);
    await say(at.jay, target, words);
    await held.entered;
    await addIssue(at.jay, at.workspaceId);
    await look();
    const waiting = () =>
      unrestricted((tx) => tx.happening.count({ where: { workspaceId: at.workspaceId } }));
    await expect(waiting()).resolves.toBe(1);

    await remove(at.jay, at, id);
    await expect(threadOf(at.jay, target)).resolves.toMatchObject({ returns: [] });
    if (isBack) {
      await restore(at.jay, at, id);
      await changeTo(at.jay, at, id, "resume");
    }
    await allLookedAt(at);
    held.release();
    await untilRun(at.jay, target, "complete");
    await expect(starts(at, id)).resolves.toEqual([]);
  });

  it("ends all runs that stand side by side, one that works and one that waits", async () => {
    const at = await office();
    const id = await addFor(at.jay, at, [on("issue_added")], { instruction: doing(question) });
    await addIssue(at.jay, at.workspaceId, { title: "First" });
    await allLookedAt(at);
    await untilRuns(at.jay, at, id, ["waits"]);
    const words = `Answer slowly ${randomUUID()}.`;
    const held = holdAnswer(words);
    await unrestricted((tx) =>
      tx.routine.updateMany({ where: { id }, data: { instruction: words } }),
    );
    await addIssue(at.jay, at.workspaceId, { title: "Second" });
    await allLookedAt(at);
    await held.entered;
    await untilRuns(at.jay, at, id, ["working", "waits"]);
    const { runs } = await routineOf(at.jay, at, id);
    const [works, waits] = runs.map(({ conversationId }) => ({
      workspaceId: at.workspaceId,
      conversationId: conversationId ?? "",
    }));
    if (!works || !waits) {
      throw new Error("No two runs");
    }

    await remove(at.jay, at, id);
    held.release();
    await untilRun(at.jay, works, "stopped");
    await expect(waitingFor(at.jay, at)).resolves.toEqual([]);
    expect((await cardOf(at.jay, waits)).state).not.toBe("open");
    // Its history says after a restore what happened each time.
    const after = await restore(at.jay, at, id);
    expect(after.runs).toMatchObject([
      { state: "stopped", happened: { subject: { title: "Second" } } },
      { state: "expired", happened: { subject: { title: "First" } } },
    ]);
  });

  it("keeps the runs of one moment apart in its history", async () => {
    const at = await office();
    const id = await addFor(at.jay, at, [on("contact_added")]);
    const moment = new Date();
    await unrestricted(async (tx) => {
      await noteContact(tx, at, moment);
      await noteContact(tx, at, moment);
    });
    await allLookedAt(at);
    await untilRuns(at.jay, at, id, ["done", "done"]);
    await remove(at.jay, at, id);
    await restore(at.jay, at, id);
    const history = (before: { dueAt: string; id: string } | null) =>
      at.jay.ask(
        endpoints.routineHistory,
        { workspaceId: at.workspaceId, routineId: id },
        { before },
      );
    const { runs } = await history(null);
    expect(runs.map(({ dueAt }) => dueAt)).toEqual([moment.toISOString(), moment.toISOString()]);
    const [first, second] = runs;
    if (!first || !second) {
      throw new Error("No two runs");
    }
    expect((await history({ dueAt: first.dueAt, id: first.id })).runs).toMatchObject([
      { id: second.id },
    ]);
  });
});

describe.concurrent("something that a start names is deleted", () => {
  const reason = { kind: "start_gone", what: "label", name: "Bug" };

  it.each(["on", "paused by a person"])(
    "while the routine is in Trash, which was %s before, and it says what",
    async (stood) => {
      const at = await office();
      const bug = await addLabel(at, "Bug");
      const id = await addFor(at.jay, at, [on("issue_labeled", { label: "Bug" })]);
      if (stood !== "on") {
        await changeTo(at.jay, at, id, "pause");
      }
      await remove(at.jay, at, id);
      await deleteLabel(at, bug.id);
      await expect(troubleOf(at.jay, at, id)).resolves.toEqual([]);

      await expect(restore(at.jay, at, id)).resolves.toMatchObject({
        state: "paused",
        pausedBecause: reason,
      });
      await expect(troubleOf(at.jay, at, id)).resolves.toMatchObject([{ kind: "paused", reason }]);
      const target = { workspaceId: at.workspaceId, routineId: id };
      await expect(
        outcome(at.jay.call(endpoints.changeRoutine, target, { change: "resume" })),
      ).resolves.toEqual(problem(409, "nothing_left"));
    },
  );

  it("before the routine goes to Trash, and it still says what after a restore", async () => {
    const at = await office();
    const bug = await addLabel(at, "Bug");
    const id = await addFor(at.jay, at, [on("issue_labeled", { label: "Bug" })]);
    await deleteLabel(at, bug.id);
    await remove(at.jay, at, id);
    await expect(restore(at.jay, at, id)).resolves.toMatchObject({
      state: "paused",
      pausedBecause: reason,
    });
  });

  it("while a finished one is in Trash, which stays finished", async () => {
    const at = await office();
    const bug = await addLabel(at, "Bug");
    const id = await addFor(at.jay, at, [on("issue_labeled", { label: "Bug" })]);
    await changeTo(at.jay, at, id, "stop");
    await remove(at.jay, at, id);
    await deleteLabel(at, bug.id);
    await expect(restore(at.jay, at, id)).resolves.toMatchObject({
      state: "finished",
      pausedBecause: null,
    });
  });
});
