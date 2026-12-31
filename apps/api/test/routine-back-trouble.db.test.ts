import { randomUUID } from "node:crypto";
import { api, endpoints, MOST_FAILURES } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  holdAnswer,
  read,
  requestsAbout,
  say,
  stop,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import {
  allow,
  ask,
  askFirst,
  askToComeBack,
  bringForward,
  cardOf,
  changeTo,
  clockOf,
  comeDue,
  daily,
  doing,
  FRIDAY,
  hoursAgo,
  look,
  loseModel,
  makeDue,
  office,
  onceIn,
  page,
  PLAIN,
  question,
  remove,
  routineOf,
  runNow,
  save,
  see,
  tell,
  told,
  troubleOf,
  untilLast,
  untilRuns,
  waitingFor,
} from "./routines.ts";
import type { Office } from "./routines.ts";

// What goes wrong for a routine that comes back to a thread. The thread was a person's before.

beforeAll(async () => {
  await work();
  await work();
});

const weekly = { when: [FRIDAY], answersIn: "this_thread" };
const runsOf = (routineId: string) =>
  unrestricted((tx) => tx.routineRun.count({ where: { routineId } }));
const cardsIn = async (at: Office, target: Parameters<typeof read>[1]) =>
  (await read(at.jay, target)).requests.map(({ state }) => state);
/** A person asks for something that lasts until `release`. */
async function keepBusy(at: Office, target: Parameters<typeof say>[1]) {
  const words = `At work ${randomUUID()}.`;
  const held = holdAnswer(words);
  await say(at.jay, target, words);
  await held.entered;
  return async () => {
    held.release();
    await untilRun(at.jay, target, "complete");
  };
}

/** One whose run left a card in a thread where a person has one too. */
async function twoCards() {
  const at = await office();
  const { id, target } = await askToComeBack(at.jay, at, {
    ...weekly,
    instruction: doing(question),
  });
  await askFirst(at, "write_page");
  await say(at.jay, target, doing(page("Mine")));
  await untilRun(at.jay, target, "complete");
  await comeDue(id);
  await untilRuns(at.jay, at, id, ["waits"]);
  await untilRun(at.jay, target, "complete");
  await expect(cardsIn(at, target)).resolves.toEqual(["open", "open"]);
  return { at, id, target };
}

describe.concurrent("the cards in the thread to which a routine comes back", () => {
  it("stay open when the next run begins", async () => {
    const { at, id, target } = await twoCards();
    await comeDue(id);
    // It asks the same, which waits with the card that is there already.
    await untilRuns(at.jay, at, id, ["done", "waits"]);
    await expect(cardsIn(at, target)).resolves.toEqual(["open", "open"]);
  });

  it.each([
    ["ends", (at: Office, id: string) => changeTo(at.jay, at, id, "stop")],
    ["is deleted", (at: Office, id: string) => remove(at.jay, at, id)],
  ] as const)("stay open when it %s", async (_, end) => {
    const { at, id, target } = await twoCards();
    await end(at, id);
    await expect(cardsIn(at, target)).resolves.toEqual(["open", "open"]);
    await expect(waitingFor(at.jay, at)).resolves.toHaveLength(2);
  });
});

describe.concurrent("a time that comes while other work goes on in the thread", () => {
  it("stays due, and the agent hears afterwards that it is late", async () => {
    const at = await office();
    const words = `Look late ${randomUUID()}.`;
    const { id, target } = await askToComeBack(at.jay, at, { ...weekly, instruction: words });
    const release = await keepBusy(at, target);
    const due = await makeDue(id, new Date(Date.now() - 3 * 60_000));
    await look();
    expect(await runsOf(id)).toBe(0);
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ nextAt: due });
    await release();
    await look();
    await expect(untilLast(at.jay, at, id, "done")).resolves.toMatchObject({ dueAt: due });
    const began = (await read(at.jay, target)).events.findLast(({ kind }) => kind === "routine");
    expect(began).toMatchObject({ isBack: true, lateAt: expect.any(String) });
    const heard = requestsAbout(words).map(({ body }) => JSON.stringify(body));
    expect(heard.at(-1)).toContain("because Runhall was off or other work went on here");
  });

  it("stays due when the routine gets another name, and moves with new times", async () => {
    const at = await office();
    const { id, target } = await askToComeBack(at.jay, at, {
      when: [daily(clockOf(hoursAgo(1)))],
      answersIn: "this_thread",
    });
    const release = await keepBusy(at, target);
    const due = await makeDue(id);
    await tell(at.jay, at, [save({ routineId: id, name: "Renamed" })]);
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({
      name: "Renamed",
      nextAt: due,
    });
    await tell(at.jay, at, [save({ routineId: id, when: [FRIDAY] })]);
    const { nextAt } = await routineOf(at.jay, at, id);
    expect(Date.parse(nextAt ?? due)).toBeGreaterThan(Date.now());
    await release();
  });

  it.each(["works", "is paused"] as const)(
    "is missed after twelve hours in which the thread %s",
    async (how) => {
      const at = await office();
      const { id, target } = await askToComeBack(at.jay, at, { ...weekly, runs: 2 });
      const words = `At work ${randomUUID()}.`;
      const held = holdAnswer(words);
      const calls = doing({ name: "find_routines", input: {} });
      await say(at.jay, target, how === "works" ? words : `${words}\n${calls}`);
      await held.entered;
      if (how === "is paused") {
        await loseModel(at);
        held.release();
        await untilRun(at.jay, target, "paused");
      }
      const due = await makeDue(id, hoursAgo(11));
      await look();
      await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ nextAt: due, runs: [] });
      await comeDue(id, hoursAgo(13));
      const { runs, state, runsLeft } = await routineOf(at.jay, at, id);
      expect(runs).toMatchObject([
        { state: "missed", missedBecause: "busy", conversationId: null },
      ]);
      expect({ state, runsLeft }).toEqual({ state: "on", runsLeft: 2 });
      await expect(troubleOf(at.jay, at, id)).resolves.toMatchObject([
        { kind: "missed", because: "busy" },
      ]);
      held.release();
    },
  );
});

/** Why the last time of this one was missed, once it is over, and what its person hears of it. */
async function endOf(at: Office, id: string) {
  const { runs } = await vi.waitFor(async () => {
    const routine = await routineOf(at.jay, at, id);
    expect(routine).toMatchObject({ state: "finished", nextAt: null });
    return routine;
  });
  const heard = (await troubleOf(at.jay, at, id)).flatMap((trouble) =>
    trouble.kind === "missed" ? [trouble.because] : [],
  );
  return { because: runs[0]?.missedBecause, heard };
}

describe.concurrent("the last time of a routine never ends without a word", () => {
  it("when Runhall was off for too long", async () => {
    const at = await office();
    const { id } = await askToComeBack(at.jay, at);
    await bringForward(id, 13 * 60);
    await look();
    await expect(endOf(at, id)).resolves.toEqual({ because: "off", heard: ["off"] });
    await see(at.jay, at, id);
    await expect(troubleOf(at.jay, at, id)).resolves.toEqual([]);
  });

  it("when its thread was busy for too long", async () => {
    const at = await office();
    const { id, target } = await askToComeBack(at.jay, at);
    const release = await keepBusy(at, target);
    await bringForward(id, 13 * 60);
    await look();
    await expect(endOf(at, id)).resolves.toEqual({ because: "busy", heard: ["busy"] });
    await release();
  });

  it("when the run before it still works", async () => {
    const at = await office();
    const words = `Slowly ${randomUUID()}.`;
    const { id } = await askToComeBack(at.jay, at, {
      instruction: words,
      when: [onceIn(60), onceIn(120)],
    });
    const held = holdAnswer(words);
    await comeDue(id, hoursAgo(1));
    await held.entered;
    await bringForward(id);
    await look();
    await expect(endOf(at, id)).resolves.toEqual({ because: "working", heard: ["working"] });
    held.release();
    await untilRuns(at.jay, at, id, ["missed", "done"]);
  });

  it("when its person could not use the agent", async () => {
    const at = await office();
    const { workspaceId, mira } = at;
    const { id } = await askToComeBack(at.jay, at);
    const roleId = randomUUID();
    const role = { name: "Finance", unrestricted: false, memberIds: [] };
    await mira.ask(api.people.saveReadRole, { workspaceId, roleId }, role);
    const all = { reads: [], edits: [] };
    const finance = { reads: [roleId], edits: [] };
    await mira.ask(api.agents.setRoles, at.agentOf(), { ...finance, base: all });
    await bringForward(id);
    await look();
    await mira.ask(api.agents.setRoles, at.agentOf(), { ...all, base: finance });
    await expect(endOf(at, id)).resolves.toEqual({ because: "access", heard: ["access"] });
  });

  it("when its runs failed too often", async () => {
    const at = await office();
    const { id } = await askToComeBack(at.jay, at);
    const { conversationId } = await ask(at.jay, at, []);
    await unrestricted((tx) =>
      tx.routineRun.createMany({
        data: Array.from({ length: MOST_FAILURES }, (_, index) => ({
          workspaceId: at.workspaceId,
          id: randomUUID(),
          routineId: id,
          conversationId,
          dueAt: hoursAgo(10 - index),
          startedBy: "time" as const,
          outcome: { kind: "failed", reason: "model_removed" },
          endedAt: new Date(),
        })),
      }),
    );
    await bringForward(id);
    await look();
    await expect(endOf(at, id)).resolves.toEqual({ because: "failed", heard: ["failed"] });
  });
});

describe.concurrent("a routine that comes back and fails", () => {
  it("is paused after five runs, each in place of the last, with one line at a time", async () => {
    const at = await office();
    const { id, target } = await askToComeBack(at.jay, at, weekly);
    await loseModel(at);
    const failed = Array.from({ length: MOST_FAILURES }, () => "failed" as const);
    for (let count = 1; count <= MOST_FAILURES; count += 1) {
      await comeDue(id, hoursAgo(10 - count));
      await untilRuns(at.jay, at, id, failed.slice(0, count));
      await expect(troubleOf(at.jay, at, id)).resolves.toMatchObject(
        count === 1 ? [{ kind: "failed", conversationId: target.conversationId }] : [],
      );
      if (count === 1) {
        await see(at.jay, at, id);
      }
    }
    await makeDue(id);
    await look();
    await vi.waitFor(async () =>
      expect(await routineOf(at.jay, at, id)).toMatchObject({
        state: "paused",
        pausedBecause: "model_removed",
      }),
    );
    await expect(troubleOf(at.jay, at, id)).resolves.toMatchObject([{ kind: "paused" }]);
    // The paused run in the thread is the same trouble, and no line of its own.
    const { news } = await at.jay.ask(endpoints.inbox, { workspaceId: at.workspaceId }, null);
    expect(news).toEqual([]);

    // Someone can try it by hand, which takes the place of the one that failed.
    await runNow(at.jay, at, id);
    await vi.waitFor(async () => expect(await runsOf(id)).toBe(MOST_FAILURES + 1));
    await untilRuns(at.jay, at, id, failed);
  });
});

/** A later run did its work. */
async function works(at: Office, id: string, target: Parameters<typeof read>[1]) {
  await tell(at.jay, at, [save({ routineId: id, instruction: PLAIN })]);
  await comeDue(id, hoursAgo(1));
  await untilRuns(at.jay, at, id, ["done", "waits"]);
  await untilRun(at.jay, target, "complete");
}
/** A later run failed, and then someone turned the routine off and on. */
async function failsBefore(
  at: Office,
  routineId: string,
  { workspaceId, conversationId }: Parameters<typeof read>[1],
) {
  const outcome = { kind: "failed", reason: "model_removed" };
  const when = { dueAt: hoursAgo(1), endedAt: hoursAgo(0.5), startedBy: "time" as const };
  const row = { id: randomUUID(), workspaceId, routineId, conversationId, outcome, ...when };
  await unrestricted((tx) => tx.routineRun.createMany({ data: row }));
  await changeTo(at.jay, at, routineId, "pause");
  await changeTo(at.jay, at, routineId, "resume");
}

describe.concurrent("a run that fails when no line of its routine says it", () => {
  it.each([
    ["a newer one did its work", works, "done"],
    ["someone turned it on again after a newer one failed", failsBefore, "failed"],
  ] as const)("is news of its thread, after %s", async (_, happens, state) => {
    const at = await office();
    const { jay, workspaceId } = at;
    const { id, target } = await askToComeBack(jay, at, {
      ...weekly,
      instruction: doing(question),
    });
    await comeDue(id, hoursAgo(2));
    await untilRuns(jay, at, id, ["waits"]);
    await untilRun(jay, target, "complete");
    const { id: requestId } = await cardOf(jay, target);
    await happens(at, id, target);
    await loseModel(at);
    const answer = { decision: "answer" as const, answers: ["May"] };
    await jay.ask(api.requests.decide, { workspaceId, requestId }, answer);
    await untilRuns(jay, at, id, [state, "failed"]);
    await expect(jay.ask(endpoints.inbox, { workspaceId }, null)).resolves.toMatchObject({
      news: [{ thread: { id: target.conversationId }, items: [{ kind: "paused" }] }],
      routines: [],
      waiting: [],
    });
    // The next failure is one line of the routine, as always.
    await stop(jay, target);
    await comeDue(id);
    await untilRuns(jay, at, id, ["failed", state, "stopped"]);
    await expect(jay.ask(endpoints.inbox, { workspaceId }, null)).resolves.toMatchObject({
      news: [],
      routines: [{ routine: { id } }],
    });
  });

  it("is news for another owner of its thread", async () => {
    const at = await office();
    const { mira, jay, workspaceId } = at;
    const target = await ask(mira, at, [], { words: "Hello. Continue.", shared: true });
    await untilRun(mira, target, "complete");
    await say(jay, target, doing(save({ name: "Look again", instruction: PLAIN, ...weekly })));
    await untilRun(jay, target, "complete");
    const [change] = await told(jay, target);
    const id = change?.routine?.id ?? "";
    await loseModel(at);
    await comeDue(id);
    await untilRuns(jay, at, id, ["failed"]);
    await expect(jay.ask(endpoints.inbox, { workspaceId }, null)).resolves.toMatchObject({
      news: [],
      routines: [{ routine: { id } }],
    });
    await expect(mira.ask(endpoints.inbox, { workspaceId }, null)).resolves.toMatchObject({
      news: [{ thread: { id: target.conversationId }, items: [{ kind: "paused" }] }],
      routines: [],
    });
  });
});

it("Allow in this routine holds for one that comes back, and not for a person there", async () => {
  const at = await office();
  await askFirst(at, "write_page");
  const { id, target } = await askToComeBack(at.jay, at, {
    ...weekly,
    instruction: doing(page("Figures")),
  });
  await comeDue(id, hoursAgo(1));
  await untilRuns(at.jay, at, id, ["waits"]);
  const card = await cardOf(at.jay, target);
  expect(card.routine).toEqual({ id, name: "Look again" });
  await expect(allow(at.jay, at, card.id, "routine")).resolves.toMatchObject({
    allowance: "routine",
    routine: { id },
  });
  await untilRuns(at.jay, at, id, ["done"]);
  await comeDue(id);
  await untilRuns(at.jay, at, id, ["done", "done"]);
  await expect(cardsIn(at, target)).resolves.toEqual(["allowed"]);

  await say(at.jay, target, doing(page("Mine")));
  await vi.waitFor(async () => {
    const { requests } = await read(at.jay, target);
    expect(requests.find(({ state }) => state === "open")).toMatchObject({ routine: null });
  });
});
