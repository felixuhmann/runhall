import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { HistoryPlace } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { holdAnswer, outcome, problem, say, unrestricted, untilRun, work } from "./harness.ts";
import type { Person } from "./harness.ts";
import {
  addRoutine,
  ask,
  askFirst,
  askToComeBack,
  cardOf,
  changeTo,
  comeDue,
  control,
  doing,
  FRIDAY,
  hoursAgo,
  loseModel,
  office,
  page,
  question,
  routineOf,
  runNow,
  save,
  see,
  tell,
  told,
  troubleOf,
  untilLast,
} from "./routines.ts";
import type { Office } from "./routines.ts";

beforeAll(() => work());

type Place = Pick<Office, "workspaceId">;

const flag = { name: "flag_result", input: { line: "The figures are ready" } };
const all = (who: Person, { workspaceId }: Place) =>
  who.ask(endpoints.routines, { workspaceId }, null);
const listed = async (who: Person, at: Place, id: string) =>
  (await all(who, at)).find((routine) => routine.id === id);
const historyOf = (
  who: Person,
  { workspaceId }: Place,
  routineId: string,
  before: HistoryPlace | null = null,
) => who.ask(endpoints.routineHistory, { workspaceId, routineId }, { before });

/** Times that came and went, one for each outcome, the first one so many hours ago. */
const add = (at: Place, routineId: string, hours: number, outcomes: Array<object>) =>
  unrestricted((tx) =>
    tx.routineRun.createMany({
      data: outcomes.map((became, index) => {
        const dueAt = hoursAgo(hours - index);
        const { workspaceId } = at;
        const run = { workspaceId, id: randomUUID(), routineId, startedBy: "time" as const };
        return { ...run, dueAt, outcome: became, endedAt: dueAt };
      }),
    }),
  );

describe.concurrent("the list of routines", () => {
  it("shows each one that someone sees, with its agent, its last run and who paused it", async () => {
    const at = await office();
    const shared = await addRoutine(at.jay, at, { who: "everyone", name: "Shared" });
    const own = await addRoutine(at.jay, at, { name: "Own" });
    const other = await at.hire("Atlas");
    const paused = await addRoutine(at.mira, { ...at, agentId: other }, { who: "everyone" });
    await changeTo(at.jay, at, paused, "pause");
    await runNow(at.jay, at, shared);
    await untilLast(at.jay, at, shared, "done");

    const forMira = await all(at.mira, at);
    expect(forMira.map(({ id }) => id).toSorted()).toEqual([paused, shared].toSorted());
    expect(await listed(at.jay, at, own)).toMatchObject({ isShared: false, last: null });
    expect(await listed(at.mira, at, shared)).toMatchObject({
      agent: { id: at.agentId, name: "Cleo" },
      state: "on",
      last: { state: "done", startedBy: "hand" },
      trouble: [],
      pausedBy: null,
    });
    expect(await listed(at.mira, at, paused)).toMatchObject({
      agent: { id: other, name: "Atlas" },
      state: "paused",
      nextAt: null,
      pausedBecause: null,
      pausedBy: { id: at.jay.id, name: "Jay" },
    });
    await changeTo(at.mira, at, paused, "resume");
    expect(await listed(at.mira, at, paused)).toMatchObject({ state: "on", pausedBy: null });
  });

  it("names the person for whom an agent paused it", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at, { who: "everyone" });
    await tell(at.jay, at, [control(id, "pause")], { shared: true });
    expect(await listed(at.mira, at, id)).toMatchObject({
      state: "paused",
      pausedBy: { id: at.jay.id },
    });
  });

  it("says the same as the inbox of its owner, and each person reads it for themselves", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at, { who: "everyone" });
    await loseModel(at);
    await add(at, id, 5, [{ kind: "missed", because: "off" }]);
    await runNow(at.mira, at, id);
    await untilLast(at.jay, at, id, "failed");

    const news = await troubleOf(at.jay, at, id);
    expect(news.map(({ kind }) => kind)).toEqual(["failed", "missed"]);
    for (const who of [at.jay, at.mira]) {
      expect((await listed(who, at, id))?.trouble).toEqual(news);
      expect((await routineOf(who, at, id)).trouble).toEqual(news);
    }
    // Only its owner has it in the inbox.
    expect(await troubleOf(at.mira, at, id)).toEqual([]);

    await see(at.mira, at, id);
    expect((await listed(at.mira, at, id))?.trouble).toEqual([]);
    expect((await listed(at.jay, at, id))?.trouble).toEqual(news);
    await see(at.jay, at, id);
    expect((await listed(at.jay, at, id))?.trouble).toEqual([]);
    expect(await troubleOf(at.jay, at, id)).toEqual([]);
    // Its last run still says it.
    expect((await listed(at.jay, at, id))?.last).toMatchObject({ state: "failed" });
  });
});

describe.concurrent("the history of a routine", () => {
  it("tells what became of each time, what a run had to say and how long it took", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at, { who: "everyone", instruction: doing(flag) });
    await add(at, id, 9, [
      { kind: "missed", because: "off" },
      { kind: "skipped", reason: null },
      { kind: "failed", reason: "too_long" },
    ]);
    await comeDue(id);
    const byTime = await untilLast(at.mira, at, id, "done");
    await runNow(at.jay, at, id);
    const byHand = await untilLast(at.jay, at, id, "done");
    expect(byHand.id).not.toBe(byTime.id);

    const { runs, next } = await historyOf(at.jay, at, id);
    const line = flag.input.line;
    expect(runs).toMatchObject([
      { id: byHand.id, state: "done", startedBy: "hand", line },
      { id: byTime.id, state: "done", startedBy: "time", line },
      { state: "failed", reason: "too_long", conversationId: null, line: null, tookSeconds: null },
      { state: "skipped", conversationId: null },
      { state: "missed", missedBecause: "off", conversationId: null },
    ]);
    expect(runs[0]?.tookSeconds).toBeGreaterThanOrEqual(0);
    expect(runs[0]?.tookSeconds).toBeLessThan(60);
    expect(next).toBeNull();
  });

  it("does not count the time that a run waits for an answer", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at, { instruction: doing(question) });
    await runNow(at.mira, at, id);
    const run = await untilLast(at.mira, at, id, "waits");
    // Longer ago than a test takes.
    await unrestricted(
      (tx) =>
        tx.$executeRaw`
        UPDATE "request" SET "created_at" = "created_at" - interval '3 hours'
        WHERE "conversation_id" = ${run.conversationId}::uuid`,
    );
    const [past] = (await historyOf(at.mira, at, id)).runs;
    expect(past).toMatchObject({ state: "waits", line: null });
    expect(past?.tookSeconds).toBeLessThan(60);
  });

  it("comes in pages, each run once, also those that things of the same moment started", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at, { who: "everyone" });
    const skipped = Array.from({ length: 40 }, () => ({ kind: "skipped", reason: null }));
    await add(at, id, 60, skipped);
    const [dueAt, { workspaceId }] = [hoursAgo(30.5), at];
    const outcome = { kind: "missed", because: "limit" };
    // Across the end of the first page and of the second one.
    await unrestricted((tx) =>
      tx.routineRun.createMany({
        data: Array.from({ length: 30 }, () => ({
          workspaceId,
          id: randomUUID(),
          routineId: id,
          startedBy: "event" as const,
          eventId: randomUUID(),
          dueAt,
          outcome,
          endedAt: dueAt,
        })),
      }),
    );
    const seen: Array<string> = [];
    let before: HistoryPlace | null = null;
    const lengths: Array<number> = [];
    do {
      const { runs, next }: Awaited<ReturnType<typeof historyOf>> = await historyOf(
        at.jay,
        at,
        id,
        before,
      );
      seen.push(...runs.map((run) => run.id));
      lengths.push(runs.length);
      before = next;
    } while (before);
    expect(lengths).toEqual([25, 25, 20]);
    expect(new Set(seen).size).toBe(70);
  });

  it("is not there for someone who does not see the routine", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    const target = { workspaceId: at.workspaceId, routineId: id };
    const asked = at.mira.call(endpoints.routineHistory, target, { before: null });
    await expect(outcome(asked)).resolves.toEqual(problem(404, "not_found"));
    await expect(all(at.mira, at)).resolves.toEqual([]);
  });
});

it("needs attention once its time passed and no run began, unless other work goes on in its thread", async () => {
  const at = await office();
  const id = await addRoutine(at.mira, at);
  const { id: idle } = await askToComeBack(at.mira, at);
  const { id: waiting, target } = await askToComeBack(at.mira, at);
  const words = `Busy ${randomUUID()}.`;
  const held = holdAnswer(words);
  await say(at.mira, target, words);
  await held.entered;
  const nextAt = hoursAgo(1);
  const dueAt = nextAt.toISOString();
  // Again when the worker looks in between, which it does every ten seconds, and begins them.
  await vi.waitFor(async () => {
    await unrestricted((tx) =>
      tx.routine.updateMany({
        where: { id: { in: [id, idle, waiting] } },
        data: { nextAt, state: "on" },
      }),
    );
    const found = new Map((await all(at.mira, at)).map((routine) => [routine.id, routine]));
    expect(found.get(waiting)).toMatchObject({ nextAt: dueAt, trouble: [] });
    expect(found.get(id)?.trouble).toMatchObject([{ kind: "overdue", dueAt }]);
    expect(found.get(idle)?.trouble).toMatchObject([{ kind: "overdue", dueAt }]);
  });
  held.release();
});

const asks = (text: string) => ({
  name: "ask_person",
  input: { questions: [{ question: text, choices: [] }] },
});

describe.concurrent("what a run asks", () => {
  it("belongs to the start that asked, also beside another routine in the thread and from a task", async () => {
    const at = await office();
    const task = `Task.\nCalls: ${JSON.stringify([asks("Which year?")])}`;
    const handing = { name: "delegate", input: { tasks: [{ title: "Year", task }] } };
    const texts = ["Which month?", "Which quarter?"];
    const target = await ask(
      at.mira,
      at,
      texts.map((text) =>
        save({
          name: text,
          instruction: doing(asks(text)),
          when: [FRIDAY],
          answersIn: "this_thread",
        }),
      ),
    );
    await untilRun(at.mira, target, "complete");
    const ids = (await told(at.mira, target)).flatMap(({ routine }) => routine?.id ?? []);
    ids.push(await addRoutine(at.mira, at, { instruction: doing(handing) }));
    // This one is of no routine. What a person says later would close the questions before it.
    await say(at.mira, target, doing(asks("Which day?")));
    await untilRun(at.mira, target, "complete");
    const starts: Array<{ id: string; routineId: string }> = [];
    for (const routineId of ids) {
      await runNow(at.mira, at, routineId);
      const { id } = await untilLast(at.mira, at, routineId, "waits");
      starts.push({ id, routineId });
    }
    await vi.waitFor(async () => {
      const { waiting } = await at.mira.ask(endpoints.inbox, { workspaceId: at.workspaceId }, null);
      const byTitle = new Map(waiting.map(({ card, routineRun }) => [card.title, routineRun]));
      expect([...texts, "Which year?", "Which day?"].map((text) => byTitle.get(text))).toEqual([
        ...starts,
        null,
      ]);
    }, 20_000);
  });

  it("says that it ends with the next run only when it does", async () => {
    const at = await office();
    await askFirst(at, "write_page");
    const instruction = doing(page("Report"));
    const id = await addRoutine(at.mira, at, { instruction });
    const { id: back } = await askToComeBack(at.mira, at, {
      instruction,
      when: [FRIDAY],
      answersIn: "this_thread",
    });
    for (const routineId of [id, back]) {
      await runNow(at.mira, at, routineId);
    }
    const old = await untilLast(at.mira, at, id, "waits");
    const inThread = await untilLast(at.mira, at, back, "waits");
    await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({ endsWithNext: true });
    await expect(routineOf(at.mira, at, back)).resolves.toMatchObject({ endsWithNext: false });

    // From here on the thread is hers.
    await say(at.mira, old, "I will look at it.");
    await untilRun(at.mira, old, "complete");
    await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({ endsWithNext: false });
    for (const routineId of [id, back]) {
      await comeDue(routineId);
    }
    for (const run of [old, inThread]) {
      await expect(cardOf(at.mira, run)).resolves.toMatchObject({ state: "open" });
    }
  });
});
