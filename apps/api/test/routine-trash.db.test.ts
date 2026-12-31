import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { DAY, outcome, problem, read, unrestricted, untilBlocked, work } from "./harness.ts";
import type { Person } from "./harness.ts";
import {
  addMailRoutine,
  addRoutine,
  allow,
  askToComeBack,
  bringForward,
  cardOf,
  comeDue,
  connectMail,
  control,
  doing,
  hoursAgo,
  look,
  office,
  question,
  remove,
  routineOf,
  runNow,
  runsOf,
  tell,
  troubleOf,
  untilLast,
  untilRuns,
  waitingFor,
} from "./routines.ts";
import type { Office } from "./routines.ts";

beforeAll(async () => {
  await work();
  await work();
});

const inTrash = async (who: Person, { workspaceId }: Pick<Office, "workspaceId">) =>
  (await who.ask(endpoints.trashedRoutines, { workspaceId }, null)).map(({ id }) => id);
const restore = (who: Person, { workspaceId }: Pick<Office, "workspaceId">, routineId: string) =>
  who.ask(endpoints.restoreRoutine, { workspaceId, routineId }, null);
const rowOf = (id: string) => unrestricted((tx) => tx.routine.findFirst({ where: { id } }));
const wentToTrash = (id: string, days: number) =>
  unrestricted((tx) =>
    tx.routine.updateMany({
      where: { id },
      data: { trashedAt: new Date(Date.now() - days * DAY) },
    }),
  );
const missing = problem(404, "not_found");

describe.concurrent("a routine in Trash", () => {
  it("is in no list and count, and comes back paused with its history", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at, { who: "everyone" });
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "done");
    await remove(at.mira, at, id);

    const all = () => at.jay.ask(endpoints.routines, { workspaceId: at.workspaceId }, null);
    const ofAgent = () => at.jay.ask(endpoints.agentRoutines, at.agentOf(), null);
    expect(JSON.stringify([await all(), await ofAgent()])).not.toContain(id);
    await expect(
      at.jay.ask(endpoints.trashedRoutines, { workspaceId: at.workspaceId }, null),
    ).resolves.toMatchObject([
      { id, name: "Weekly summary", agent: { name: "Cleo" }, isShared: true, daysLeft: 30 },
    ]);

    await expect(restore(at.jay, at, id)).resolves.toMatchObject({
      id,
      state: "paused",
      nextAt: null,
      runs: [{ id: run.id, state: "done", conversationId: run.conversationId }],
    });
    await expect(inTrash(at.mira, at)).resolves.toEqual([]);
    expect(JSON.stringify(await all())).toContain(id);
    await at.jay.ask(
      endpoints.changeRoutine,
      { workspaceId: at.workspaceId, routineId: id },
      { change: "resume" },
    );
    await comeDue(id);
    await untilRuns(at.jay, at, id, ["done", "done"]);
  });

  it("cannot be opened, started, changed or marked as read", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    await remove(at.jay, at, id);
    const target = { workspaceId: at.workspaceId, routineId: id };
    for (const call of [
      at.jay.call(endpoints.routine, target, null),
      at.jay.call(endpoints.startRoutine, target, { runId: randomUUID() }),
      at.jay.call(endpoints.changeRoutine, target, { change: "resume" }),
      at.jay.call(endpoints.readRoutineNews, target, { through: new Date().toISOString() }),
    ]) {
      await expect(outcome(call)).resolves.toEqual(missing);
    }
    await expect(runsOf(id)).resolves.toBe(0);
  });

  it("never begins by the clock, and the database keeps it off", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    await remove(at.jay, at, id);
    await expect(rowOf(id)).resolves.toMatchObject({ state: "paused", nextAt: null });
    await expect(
      unrestricted((tx) =>
        tx.routine.updateMany({ where: { id }, data: { state: "on", nextAt: hoursAgo(1) } }),
      ),
    ).rejects.toThrow("routine_in_trash_is_off");
    await look();
    await expect(runsOf(id)).resolves.toBe(0);
  });

  it("is one of whoever sees it, and nobody else finds or restores it", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    await remove(at.jay, at, id);
    await expect(inTrash(at.mira, at)).resolves.toEqual([]);
    const target = { workspaceId: at.workspaceId, routineId: id };
    await expect(outcome(at.mira.call(endpoints.restoreRoutine, target, null))).resolves.toEqual(
      missing,
    );
    await expect(inTrash(at.jay, at)).resolves.toEqual([id]);
    await expect(restore(at.jay, at, id)).resolves.toMatchObject({ state: "paused" });
  });

  it("keeps the state of one that was over", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    const target = { workspaceId: at.workspaceId, routineId: id };
    await at.jay.ask(endpoints.changeRoutine, target, { change: "stop" });
    await remove(at.jay, at, id);
    await expect(restore(at.jay, at, id)).resolves.toMatchObject({ state: "finished" });
  });

  it("stays as long as other things, and then goes with its runs but not their threads", async () => {
    const at = await office();
    const [id, kept] = [
      await addRoutine(at.jay, at),
      await addRoutine(at.jay, at, { name: "Kept" }),
    ];
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "done");
    for (const routineId of [id, kept]) {
      await remove(at.jay, at, routineId);
    }
    await wentToTrash(id, 31);
    await wentToTrash(kept, 29);
    // Nobody finds it from then on, also before it is really gone.
    await expect(inTrash(at.jay, at)).resolves.toEqual([kept]);
    const target = { workspaceId: at.workspaceId, routineId: id };
    await expect(outcome(at.jay.call(endpoints.restoreRoutine, target, null))).resolves.toEqual(
      missing,
    );
    await unrestricted((tx) => tx.$queryRaw`SELECT purge_expired_routines()::text`);
    await expect(Promise.all([rowOf(id), runsOf(id)])).resolves.toEqual([null, 0]);
    await expect(rowOf(kept)).resolves.toMatchObject({ id: kept });
    await expect(read(at.jay, run)).resolves.toMatchObject({ run: { status: "complete" } });
  });
});

describe.concurrent("moving a routine to Trash", () => {
  it("closes its card and takes its news out of the inbox", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at, { instruction: doing(question) });
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "waits");
    await expect(waitingFor(at.jay, at)).resolves.toHaveLength(1);
    await remove(at.jay, at, id);
    await expect(waitingFor(at.jay, at)).resolves.toEqual([]);
    await expect(troubleOf(at.jay, at, id)).resolves.toEqual([]);
    expect((await cardOf(at.jay, run)).state).not.toBe("open");
    await expect(restore(at.jay, at, id)).resolves.toMatchObject({
      runs: [{ conversationId: run.conversationId }],
    });
    await expect(waitingFor(at.jay, at)).resolves.toEqual([]);
  });

  it("does not begin the 30 days again when it is there already", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    await remove(at.jay, at, id);
    await wentToTrash(id, 10);
    await remove(at.jay, at, id);
    await expect(
      at.jay.ask(endpoints.trashedRoutines, { workspaceId: at.workspaceId }, null),
    ).resolves.toMatchObject([{ id, daysLeft: 20 }]);
  });

  it("can be undone twice, and the second does not pause what someone resumed", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at, { who: "everyone" });
    await remove(at.jay, at, id);
    await restore(at.jay, at, id);
    const target = { workspaceId: at.workspaceId, routineId: id };
    await at.jay.ask(endpoints.changeRoutine, target, { change: "resume" });
    await expect(restore(at.mira, at, id)).resolves.toMatchObject({ state: "on" });
  });

  it("ends well when two people delete and restore it at once", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at, { who: "everyone" });
    const target = { workspaceId: at.workspaceId, routineId: id };
    const calls = await unrestricted(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "routine" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const both = [at.jay, at.mira].map((who) =>
        outcome(who.call(endpoints.trashRoutine, target, null)),
      );
      await untilBlocked(tx);
      return both;
    });
    const [first, second] = await Promise.all(calls);
    expect(first).toEqual(second);
    await expect(inTrash(at.mira, at)).resolves.toEqual([id]);

    const undo = (who: Person) => outcome(who.call(endpoints.restoreRoutine, target, null));
    const trash = (who: Person) => outcome(who.call(endpoints.trashRoutine, target, null));
    const answers = await Promise.all([undo(at.jay), trash(at.mira), undo(at.mira), trash(at.jay)]);
    expect(answers.map(([status]) => status)).toEqual([200, 200, 200, 200]);
    const row = await rowOf(id);
    expect(row).toMatchObject({ state: "paused", nextAt: null });
    await expect(inTrash(at.jay, at)).resolves.toEqual(row?.trashedAt ? [id] : []);
  });

  it("leaves the thread in which it answers, and comes back to it after a restore", async () => {
    const at = await office();
    const { id, target } = await askToComeBack(at.jay, at);
    await remove(at.jay, at, id);
    await expect(read(at.jay, target)).resolves.toMatchObject({ run: { status: "complete" } });
    await expect(restore(at.jay, at, id)).resolves.toMatchObject({
      state: "paused",
      answersIn: target.conversationId,
    });
    await runNow(at.jay, at, id);
    await untilLast(at.jay, at, id, "done");
  });

  it("does not keep it from going with the thread in which it answers, its person or its agent", async () => {
    const at = await office();
    const { id } = await askToComeBack(at.jay, at);
    const own = await addRoutine(at.jay, at);
    const everyones = await addRoutine(at.jay, at, { name: "Shared", who: "everyone" });
    for (const routineId of [id, own, everyones]) {
      await remove(at.jay, at, routineId);
    }
    const jay = { workspaceId: at.workspaceId, userId: at.jay.id };
    await at.mira.ask(endpoints.removeMember, jay, null);
    await expect(Promise.all([rowOf(id), rowOf(own)])).resolves.toEqual([null, null]);
    // One for everyone stays, and someone else can bring it back.
    await expect(inTrash(at.mira, at)).resolves.toEqual([everyones]);
    await at.mira.ask(endpoints.deleteAgent, at.agentOf(), null);
    await expect(rowOf(everyones)).resolves.toBeNull();
  });
});

describe.concurrent("Allow in this routine and Trash", () => {
  it("counts for nothing there, is not listed, and holds again after a restore", async () => {
    const at = await office();
    const mail = await connectMail(at.mira, at);
    const id = await addMailRoutine(at.mira, at);
    await comeDue(id, hoursAgo(1));
    const run = await untilLast(at.mira, at, id, "waits");
    await allow(at.mira, at, (await cardOf(at.mira, run)).id, "routine");
    await untilLast(at.mira, at, id, "done");
    const grants = async () =>
      (await at.mira.ask(endpoints.agentTools, at.agentOf(), null)).flatMap((tool) => tool.grants);
    await expect(grants()).resolves.toMatchObject([{ scope: "routine" }]);
    await remove(at.mira, at, id);
    await expect(grants()).resolves.toEqual([]);
    expect(await cardOf(at.mira, run)).toMatchObject({ routine: null });

    await restore(at.mira, at, id);
    await expect(grants()).resolves.toMatchObject([{ scope: "routine" }]);
    await runNow(at.mira, at, id);
    await untilRuns(at.mira, at, id, ["done", "done"]);
    expect(mail.sent()).toBe(2);
  });

  it("cannot be chosen on a card of one in Trash", async () => {
    const at = await office();
    await connectMail(at.mira, at);
    const id = await addMailRoutine(at.jay, at, { who: "everyone" });
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "waits");
    const { id: requestId } = await cardOf(at.jay, run);
    await remove(at.jay, at, id);
    const target = { workspaceId: at.workspaceId, requestId };
    await expect(outcome(at.jay.call(endpoints.allowInRoutine, target, null))).resolves.toEqual(
      problem(400, "invalid"),
    );
    await expect(
      unrestricted((tx) => tx.toolGrant.count({ where: { routineId: id } })),
    ).resolves.toBe(0);
  });
});

describe.concurrent("an agent", () => {
  it("moves its routine to Trash and brings it back paused", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    const [gone] = await tell(at.jay, at, [control(id, "delete")]);
    expect(gone).toMatchObject({ did: "trashed", routine: { id } });
    expect(gone?.text).toContain("It can be restored for 30 days");
    await expect(inTrash(at.jay, at)).resolves.toEqual([id]);
    const [back] = await tell(at.jay, at, [control(id, "restore")]);
    expect(back).toMatchObject({ did: "restored", routine: { id } });
    expect(back?.text).toBe(
      "Restored “Weekly summary” with its history. It does not run by itself.",
    );
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ state: "paused" });
  });

  it("does not say that one without a run left can be resumed", async () => {
    const at = await office();
    const { id } = await askToComeBack(at.jay, at, { runs: 1 });
    await bringForward(id);
    await look();
    await untilLast(at.jay, at, id, "done");
    const [, back] = await tell(at.jay, at, [control(id, "delete"), control(id, "restore")]);
    expect(back?.text).toBe("Restored “Look again” with its history. It does not run by itself.");
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ state: "finished" });
    const target = { workspaceId: at.workspaceId, routineId: id };
    await expect(
      outcome(at.jay.call(endpoints.changeRoutine, target, { change: "resume" })),
    ).resolves.toEqual(problem(409, "nothing_left"));
  });

  it("restores none of another agent, or one that its reader does not see", async () => {
    const at = await office();
    const other = await at.hire("Otto");
    const id = await addRoutine(at.jay, at);
    await remove(at.jay, at, id);
    for (const [who, agentId] of [
      [at.jay, other],
      [at.mira, at.agentId],
    ] as const) {
      const [refused] = await tell(who, { ...at, agentId }, [control(id, "restore")]);
      expect(refused).toMatchObject({ routine: null });
      expect(refused?.text).toBe(
        "You have no routine with this ID in Trash. None of yours is there. Nothing changed.",
      );
    }
    await expect(inTrash(at.jay, at)).resolves.toEqual([id]);
  });
});
