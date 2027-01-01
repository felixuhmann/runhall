import { randomUUID } from "node:crypto";
import { api, MOST_FAILURES } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  addIssue,
  holdAnswer,
  modelServer,
  outcome,
  problem,
  read,
  requestsAbout,
  say,
  setBudget,
  stored,
  unrestricted,
  untilRun,
  usedUp,
  work,
} from "./harness.ts";
import type { Target } from "./harness.ts";
import {
  addFor,
  addMailRoutine,
  addRoutine,
  allow,
  askFirst,
  bringForward,
  cardOf,
  changeTo,
  clockOf,
  comeDue,
  connectMail,
  daily,
  doing,
  FRIDAY,
  HOUR_MS,
  hoursAgo,
  look,
  loseModel,
  makeDue,
  office,
  on,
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
  troubleOf,
  untilLast,
  untilRuns,
  waitingFor,
  WEEKLY,
} from "./routines.ts";
import type { Office } from "./routines.ts";

beforeAll(async () => {
  modelServer.mail.reset();
  await work();
  await work();
});

/** Whether a call of this thread did something after a person allowed it. */
const hasRun = async ({ workspaceId, conversationId }: Target) =>
  (await stored(workspaceId)).log.some(
    (event) =>
      event.conversationId === conversationId &&
      event.kind === "made" &&
      JSON.stringify(event.content).includes('"hasRun":true'),
  );

/** The question of a task wakes the run once more, and until then it can still work. */
const untilAsked = ({ workspaceId, conversationId }: Target) =>
  vi.waitFor(
    async () => {
      const { log } = await stored(workspaceId);
      const own = log.filter((event) => event.conversationId === conversationId);
      expect(own.map(({ kind }) => kind)).toContain("results");
    },
    { timeout: 20_000, interval: 100 },
  );

/** What the runs with this instruction heard, the oldest at the beginning. */
const heardWith = (words: string) =>
  requestsAbout(words)
    .map(({ body }) => JSON.stringify(body))
    .filter((body) => body.includes("This is a run of your routine"));

/** Twelve times that came after all others, and what became of each. */
const later = ({ workspaceId }: Pick<Office, "workspaceId">, routineId: string, outcome: object) =>
  unrestricted((tx) =>
    tx.routineRun.createMany({
      data: Array.from({ length: 12 }, (_, index) => ({
        workspaceId,
        id: randomUUID(),
        routineId,
        dueAt: new Date(Date.now() + index * 1000),
        startedBy: "time" as const,
        outcome,
        endedAt: new Date(),
      })),
    }),
  );

describe.concurrent("after Runhall was off", () => {
  it("runs once for all times that passed, and the agent knows that it is late", async () => {
    const at = await office();
    const words = `Late ${randomUUID()}.`;
    const last = hoursAgo(0.5);
    last.setUTCSeconds(0, 0);
    const [first, second] = [2, 1].map((hours) => new Date(last.getTime() - hours * HOUR_MS));
    const id = await addRoutine(at.mira, at, {
      instruction: words,
      when: [first, second, last].map((time) => daily(clockOf(time ?? last))),
    });
    await comeDue(id, first);
    const run = await untilLast(at.mira, at, id, "done");
    expect(run).toMatchObject({ dueAt: last.toISOString(), startedBy: "time" });
    expect((await routineOf(at.mira, at, id)).runs).toHaveLength(1);
    const [began] = (await read(at.mira, run)).events;
    expect(began).toMatchObject({ kind: "routine", at: last.toISOString() });
    expect(began?.kind === "routine" && began.lateAt).toBeTruthy();
    const [heard] = heardWith(words);
    expect(heard).toContain("It begins late");
    expect(heard).toContain("It stands for all times that passed since");
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);
  });

  it("does not call a run late that began at its time", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at);
    await comeDue(id);
    const [began] = (await read(at.mira, await untilLast(at.mira, at, id, "done"))).events;
    expect(began).toMatchObject({ kind: "routine", lateAt: null });
  });

  it("misses a time from 13 hours ago, with one line in the inbox of its owner", async () => {
    const at = await office();
    const then = hoursAgo(13);
    then.setUTCSeconds(0, 0);
    const id = await addRoutine(at.jay, at, { when: [daily(clockOf(then))], who: "everyone" });
    await comeDue(id, then);
    const { runs, nextAt } = await routineOf(at.mira, at, id);
    expect(runs).toMatchObject([
      { state: "missed", conversationId: null, dueAt: then.toISOString() },
    ]);
    expect(nextAt).toBe(new Date(then.getTime() + 24 * HOUR_MS).toISOString());
    await expect(troubleOf(at.jay, at, id)).resolves.toMatchObject([
      { kind: "missed", dueAt: then.toISOString(), conversationId: null },
    ]);
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);
    await see(at.jay, at, id);
    await expect(troubleOf(at.jay, at, id)).resolves.toEqual([]);
  });

  it("says that a time was missed, or that a run failed, until someone reads it", async () => {
    const at = await office();
    const then = hoursAgo(13);
    then.setUTCSeconds(0, 0);
    const missed = await addRoutine(at.jay, at, { when: [daily(clockOf(then))] });
    const failed = await addRoutine(at.jay, at, { name: "Fails" });
    await loseModel(at);
    await comeDue(missed, then);
    await comeDue(failed, then);
    await comeDue(failed);
    await untilLast(at.jay, at, failed, "failed");
    // More runs after it than the inbox looks at.
    await later(at, missed, { kind: "expired" });
    await later(at, failed, { kind: "missed", because: "off" });
    await expect(troubleOf(at.jay, at, missed)).resolves.toMatchObject([
      { kind: "missed", dueAt: then.toISOString() },
    ]);
    expect((await troubleOf(at.jay, at, failed)).map(({ kind }) => kind).toSorted()).toEqual([
      "failed",
      "missed",
    ]);
    for (const id of [missed, failed]) {
      await see(at.jay, at, id);
      await expect(troubleOf(at.jay, at, id)).resolves.toEqual([]);
    }
  });
});

// One after the other, because these look ahead of time, and a look takes every routine that is due.
describe("a time that comes while the last run works", () => {
  it("is skipped, and holds back no other time", async () => {
    const at = await office();
    const last = new Date(Date.now() + HOUR_MS);
    last.setUTCSeconds(0, 0);
    const after = (minutes: number) => new Date(last.getTime() + minutes * 60_000);
    const words = `Busy ${randomUUID()}.`;
    const id = await addRoutine(at.mira, at, {
      instruction: words,
      when: [0, 15, 20].map((minutes) => daily(clockOf(after(minutes)))),
    });
    const held = holdAnswer(words);
    await look(last);
    await held.entered;
    await look(after(15));
    const { runs, nextAt } = await routineOf(at.mira, at, id);
    expect(runs).toMatchObject([
      { state: "skipped", conversationId: null, dueAt: after(15).toISOString() },
      { state: "working" },
    ]);
    expect(nextAt).toBe(after(20).toISOString());
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);
    held.release();
  });

  it("stays 15 minutes after the last run also when the clock went back", async () => {
    const at = await office();
    const last = new Date(Date.now() + HOUR_MS);
    last.setUTCSeconds(0, 0);
    const start = (minutes: number) => daily(clockOf(new Date(last.getTime() + minutes * 60_000)));
    const id = await addRoutine(at.mira, at, { when: [start(0)] });
    await look(last);
    await untilLast(at.mira, at, id, "done");
    await tell(at.mira, at, [save({ routineId: id, when: [start(-15), start(14), start(15)] })]);
    expect((await routineOf(at.mira, at, id)).nextAt).toBe(
      new Date(last.getTime() + 15 * 60_000).toISOString(),
    );
  });
});

describe.concurrent("a run that waits when the next time comes", () => {
  it("makes room: its card expires, sends nothing, and only the new one is in the inbox", async () => {
    const at = await office();
    const mail = await connectMail(at.mira, at);
    const id = await addMailRoutine(at.mira, at);
    await comeDue(id, hoursAgo(1));
    const old = await untilLast(at.mira, at, id, "waits");
    const oldCard = await cardOf(at.mira, old);
    await expect(waitingFor(at.mira, at)).resolves.toEqual([oldCard.id]);

    await comeDue(id);
    const run = await vi.waitFor(async () => {
      const latest = await untilLast(at.mira, at, id, "waits");
      expect(latest.id).not.toBe(old.id);
      return latest;
    });
    await expect(cardOf(at.mira, old)).resolves.toMatchObject({
      id: oldCard.id,
      state: "expired",
      by: null,
    });
    await expect(allow(at.mira, at, oldCard.id)).resolves.toMatchObject({ state: "expired" });
    await expect(waitingFor(at.mira, at)).resolves.toEqual([(await cardOf(at.mira, run)).id]);
    await untilRuns(at.mira, at, id, ["waits", "expired"]);
    expect(mail.sent()).toBe(0);
    const began = (await stored(at.workspaceId)).log.find(
      ({ conversationId }) => conversationId === run.conversationId,
    );
    expect(began?.content).toMatchObject({
      last: { state: "expired", threadId: old.conversationId },
    });

    await allow(at.mira, at, (await cardOf(at.mira, run)).id);
    await untilLast(at.mira, at, id, "done");
    expect(mail.sent()).toBe(1);
  });

  it("also makes room for one that a person starts by hand", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at, { instruction: doing(question) });
    await comeDue(id);
    const old = await untilLast(at.mira, at, id, "waits");
    await runNow(at.mira, at, id);
    await untilRuns(at.mira, at, id, ["waits", "expired"]);
    await expect(cardOf(at.mira, old)).resolves.toMatchObject({ state: "expired" });
  });

  it("stays when a person made it theirs, and the next one begins beside it", async () => {
    const at = await office();
    await askFirst(at, "write_page");
    const title = `Reports ${randomUUID()}`;
    const id = await addRoutine(at.mira, at, { instruction: doing(page(title)) });
    await comeDue(id, hoursAgo(1));
    const old = await untilLast(at.mira, at, id, "waits");
    await say(at.mira, old, "I will look at it. Continue.");
    await untilRun(at.mira, old, "complete");
    await comeDue(id);
    await vi.waitFor(async () =>
      expect((await untilLast(at.mira, at, id, "waits")).id).not.toBe(old.id),
    );
    await expect(cardOf(at.mira, old)).resolves.toMatchObject({ state: "open" });
  });
});

describe.concurrent("a routine that ends", () => {
  it("lets nobody allow the card of a run that waited", async () => {
    const at = await office();
    await askFirst(at, "write_page");
    const id = await addRoutine(at.mira, at, { instruction: doing(page("Reports")) });
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "waits");
    const card = await cardOf(at.mira, run);
    await remove(at.mira, at, id);
    await expect(cardOf(at.mira, run)).resolves.toMatchObject({ state: "expired", routine: null });
    await allow(at.mira, at, card.id);
    await untilRun(at.mira, run, "complete");
    await expect(hasRun(run)).resolves.toBe(false);
    await expect(waitingFor(at.mira, at)).resolves.toEqual([]);
  });

  it.each(["deletes it", "runs it again"])(
    "sends nothing from an old card once someone wanted a shared one for themselves and %s",
    async (then) => {
      const at = await office();
      const mail = await connectMail(at.mira, at);
      const id = await addMailRoutine(at.jay, at, { who: "everyone" });
      await comeDue(id, hoursAgo(1));
      const old = await untilLast(at.jay, at, id, "waits");
      const card = await cardOf(at.jay, old);
      await tell(at.mira, at, [save({ routineId: id, who: "only_me" })]);
      if (then === "deletes it") {
        await remove(at.mira, at, id);
      } else {
        await comeDue(id);
        await untilRuns(at.jay, at, id, ["waits", "expired"]);
      }
      await expect(allow(at.jay, at, card.id)).resolves.toMatchObject({ state: "expired" });
      await untilRun(at.jay, old, "complete");
      expect(mail.sent()).toBe(0);
    },
  );

  it("lets nobody bring back a run that worked beside its open card", async () => {
    const at = await office();
    await askFirst(at, "write_page");
    const title = `Open ${randomUUID()}`;
    const id = await addRoutine(at.mira, at, { instruction: doing(page(title)) });
    const held = holdAnswer(title, "tool");
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "working");
    await held.entered;
    const card = await cardOf(at.mira, run);
    await remove(at.mira, at, id);
    held.release();
    await expect(cardOf(at.mira, run)).resolves.toMatchObject({ state: "expired" });
    await allow(at.mira, at, card.id);
    expect((await read(at.mira, run)).run.status).toBe("stopped");
    await expect(hasRun(run)).resolves.toBe(false);
  });

  it("closes the questions of its run and of the tasks below it", async () => {
    const at = await office();
    const task = `Task now.\nCalls: ${JSON.stringify([question])}`;
    const handing = doing({ name: "delegate", input: { tasks: [{ title: "Ask", task }] } });
    for (const instruction of [doing(question), handing]) {
      const id = await addRoutine(at.mira, at, { instruction });
      await comeDue(id);
      const run = await untilLast(at.mira, at, id, "waits");
      if (instruction === handing) {
        await untilAsked(run);
        await untilRun(at.mira, run, "complete");
      }
      await tell(at.mira, at, [
        { name: "control_routine", input: { routineId: id, action: "stop" } },
      ]);
      await expect(cardOf(at.mira, run)).resolves.toMatchObject({ state: "expired" });
      await untilRuns(at.mira, at, id, ["expired"]);
    }
    await expect(waitingFor(at.mira, at)).resolves.toEqual([]);
  });
});

describe.concurrent("a routine that fails", () => {
  it("is paused after five runs in a row, and tells it in one line at a time", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at);
    await loseModel(at);
    const failed = Array.from({ length: MOST_FAILURES }, () => "failed" as const);
    for (let count = 1; count <= MOST_FAILURES; count += 1) {
      await comeDue(id, hoursAgo(10 - count));
      await untilRuns(at.mira, at, id, failed.slice(0, count));
      // The second failure is the same trouble, so whoever saw the first hears nothing new.
      await expect(troubleOf(at.mira, at, id)).resolves.toMatchObject(
        count === 1 ? [{ kind: "failed", reason: "model_removed" }] : [],
      );
      if (count === 1) {
        await see(at.mira, at, id);
      }
    }
    await makeDue(id);
    await look();
    await vi.waitFor(async () =>
      expect(await routineOf(at.mira, at, id)).toMatchObject({
        state: "paused",
        pausedBecause: "model_removed",
        nextAt: null,
      }),
    );
    await untilRuns(at.mira, at, id, failed);
    await expect(troubleOf(at.mira, at, id)).resolves.toMatchObject([{ kind: "paused" }]);
    const { news } = await at.mira.ask(api.inbox.list, { workspaceId: at.workspaceId }, null);
    expect(news).toEqual([]);

    // Resuming begins the count again.
    await expect(changeTo(at.mira, at, id, "resume")).resolves.toMatchObject({
      state: "on",
      pausedBecause: null,
    });
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);
    await comeDue(id);
    await vi.waitFor(async () =>
      expect(await unrestricted((tx) => tx.routineRun.count({ where: { routineId: id } }))).toBe(
        MOST_FAILURES + 1,
      ),
    );
    await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({ state: "on" });
  });

  it("begins to count again after a run that worked, also when a budget held the others back", async () => {
    const at = await office();
    const id = await addRoutine(at.mira, at);
    const fail = async (count: number, hours: number) => {
      await setBudget(at.mira, at.workspaceId, { unit: "usd", amount: 0.0001 });
      for (let run = 0; run < count; run += 1) {
        await comeDue(id, hoursAgo(hours - run));
        await expect(untilLast(at.mira, at, id, "failed")).resolves.toMatchObject({
          reason: usedUp(),
        });
      }
      await setBudget(at.mira, at.workspaceId, null);
    };
    await fail(MOST_FAILURES - 1, 9);
    await comeDue(id, hoursAgo(4));
    await untilLast(at.mira, at, id, "done");
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);
    await fail(1, 3);
    await comeDue(id, hoursAgo(1));
    await untilLast(at.mira, at, id, "done");
    await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({ state: "on" });
  });
});

/** An agent whose mail is signed out while nothing of a routine ran yet. */
async function signedOut() {
  const at = await office();
  const { server } = await connectMail(at.mira, at);
  const signOut = async () => {
    const [saved] = await at.mira.ask(api.toolServers.list, { workspaceId: at.workspaceId }, null);
    await at.mira.ask(api.toolServers.changeAccount, server, {
      owner: { kind: "workspace" },
      revision: saved?.accounts[0]?.revision ?? "",
      action: { kind: "revoke" },
    });
  };
  return { ...at, signOut };
}

describe.concurrent("an account that is signed out", () => {
  it("is one line in the inbox, and the next runs know that people heard of it", async () => {
    const at = await signedOut();
    const words = `Without mail ${randomUUID()}.`;
    const id = await addRoutine(at.mira, at, { instruction: words });
    await at.signOut();
    await comeDue(id, hoursAgo(1));
    await untilLast(at.mira, at, id, "done");
    const items = await troubleOf(at.mira, at, id);
    expect(items).toMatchObject([{ kind: "unavailable" }]);
    await see(at.mira, at, id);
    await comeDue(id);
    await untilRuns(at.mira, at, id, ["done", "done"]);
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);
    expect(heardWith(words).at(-1)).toContain(
      "have already heard that you cannot use these tools now",
    );
  });

  it.each([
    {
      last: "its only time",
      when: onceIn(60),
      more: {},
      begin: async (_: Office, id: string) => {
        await bringForward(id);
        await look();
      },
    },
    {
      last: "the last of its runs by time",
      when: WEEKLY,
      more: { runs: 1 },
      begin: async (_: Office, id: string) => {
        await comeDue(id);
      },
    },
    {
      last: "the last of its runs after an event",
      when: on("issue_added"),
      more: { runs: 1 },
      begin: async (at: Office) => {
        await addIssue(at.jay, at.workspaceId);
      },
    },
    {
      last: "the last of its runs for something new",
      when: { on: "change", tool: "find_issues", input: {}, every: 15 },
      more: { runs: 1 },
      begin: async (at: Office, routineId: string) => {
        await addIssue(at.jay, at.workspaceId);
        await unrestricted((tx) =>
          tx.routineWatch.updateMany({ where: { routineId }, data: { nextAt: new Date(0) } }),
        );
      },
    },
  ])("is the same line when $last finds it", async ({ when, more, begin }) => {
    const at = await signedOut();
    const id = await addFor(at.mira, at, [when], more);
    await at.signOut();
    await begin(at, id);
    await untilLast(at.mira, at, id, "done");
    await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({
      state: "finished",
      trouble: [{ kind: "unavailable" }],
    });
    await expect(troubleOf(at.mira, at, id)).resolves.toMatchObject([{ kind: "unavailable" }]);
    await see(at.mira, at, id);
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);
  });

  it("is the same line after Run now while the routine is paused, and only once", async () => {
    const at = await signedOut();
    const id = await addRoutine(at.mira, at);
    await at.signOut();
    await changeTo(at.mira, at, id, "pause");
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);
    await runNow(at.mira, at, id);
    await untilLast(at.mira, at, id, "done");
    await expect(troubleOf(at.mira, at, id)).resolves.toMatchObject([{ kind: "unavailable" }]);
    await see(at.mira, at, id);
    await runNow(at.mira, at, id);
    await untilRuns(at.mira, at, id, ["done", "done"]);
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);
    await changeTo(at.mira, at, id, "resume");
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);
  });
});

describe.concurrent("Allow in this routine", () => {
  it("lets the next run send without a card, and another routine still asks", async () => {
    const at = await office();
    const mail = await connectMail(at.mira, at);
    const id = await addMailRoutine(at.mira, at);
    const other = await addMailRoutine(at.mira, at, { name: "Other" });
    await comeDue(id, hoursAgo(1));
    const run = await untilLast(at.mira, at, id, "waits");
    const card = await cardOf(at.mira, run);
    expect(card.routine).toEqual({ id, name: "Weekly summary" });
    await expect(allow(at.mira, at, card.id, "routine")).resolves.toMatchObject({
      state: "allowed",
      allowance: "routine",
      isStillAllowed: true,
      routine: { id },
    });
    await untilLast(at.mira, at, id, "done");
    expect(mail.sent()).toBe(1);

    await comeDue(id);
    await untilRuns(at.mira, at, id, ["done", "done"]);
    expect(mail.sent()).toBe(2);
    await expect(waitingFor(at.mira, at)).resolves.toEqual([]);
    const settings = await at.mira.ask(api.agentTools.list, at.agentOf(), null);
    expect(settings.flatMap(({ grants }) => grants)).toMatchObject([
      { by: "Mira Berg", scope: "routine" },
    ]);

    await comeDue(other);
    await untilLast(at.mira, at, other, "waits");
    expect(mail.sent()).toBe(2);

    // A person who writes there asks for work of their own.
    await at.mira.ask(
      api.requests.askAgain,
      { workspaceId: at.workspaceId, requestId: card.id },
      null,
    );
    await comeDue(id, new Date(Date.now() - 1000));
    await untilRuns(at.mira, at, id, ["waits", "done", "done"]);
    expect(mail.sent()).toBe(2);
  });

  it("can be chosen on a card that expired, for the next time and not for the call it shows", async () => {
    const at = await office();
    const mail = await connectMail(at.mira, at);
    const id = await addMailRoutine(at.jay, at, { who: "everyone" });
    await comeDue(id, hoursAgo(2));
    const old = await untilLast(at.jay, at, id, "waits");
    const { id: requestId } = await cardOf(at.jay, old);
    const target = { workspaceId: at.workspaceId, requestId };
    await expect(outcome(at.jay.call(api.requests.allowInRoutine, target, null))).resolves.toEqual(
      problem(400, "invalid"),
    );
    await comeDue(id, hoursAgo(1));
    await untilRuns(at.jay, at, id, ["waits", "expired"]);
    for (const who of [at.jay, at.mira]) {
      await expect(who.ask(api.requests.allowInRoutine, target, null)).resolves.toMatchObject({
        state: "expired",
        isStillAllowed: true,
        routine: { id },
      });
    }
    expect(mail.sent()).toBe(0);
    await comeDue(id);
    await untilLast(at.jay, at, id, "done");
    expect(mail.sent()).toBe(1);
  });

  it("holds for a task that the run hands over, and not for what a person asks in its thread", async () => {
    const at = await office();
    await askFirst(at, "write_page");
    const [one, two] = [`Task page ${randomUUID()}`, `Own page ${randomUUID()}`];
    const task = `Task now.\nCalls: ${JSON.stringify([page(one)])}`;
    const id = await addRoutine(at.mira, at, {
      instruction: doing({ name: "delegate", input: { tasks: [{ title: "Write", task }] } }),
    });
    await comeDue(id, hoursAgo(1));
    const run = await untilLast(at.mira, at, id, "waits");
    const card = await cardOf(at.mira, run);
    await allow(at.mira, at, card.id, "routine");
    await untilLast(at.mira, at, id, "done");
    await comeDue(id);
    const next = await vi.waitFor(async () => {
      await untilRuns(at.mira, at, id, ["done", "done"]);
      return untilLast(at.mira, at, id, "done");
    });
    await say(at.mira, next, doing(page(two)));
    await vi.waitFor(async () =>
      expect(await cardOf(at.mira, next)).toMatchObject({ state: "open", routine: null }),
    );
  });

  it("is offered to someone who cannot open the task that asks", async () => {
    const at = await office();
    const { mira, jay, workspaceId } = at;
    const finance = await at.hire("Finance");
    const target = { workspaceId, agentId: finance };
    const asks = { rule: "ask", base: "on" } as const;
    await mira.ask(api.agentTools.set, { ...target, tool: "write_page" }, asks);
    const task = `Task now.\nCalls: ${JSON.stringify([page("Figures")])}`;
    const tasks = [{ title: "Write", task, agentId: finance }];
    const id = await addRoutine(mira, at, {
      who: "everyone",
      instruction: doing({ name: "delegate", input: { tasks } }),
    });
    await comeDue(id);
    const run = await untilLast(jay, at, id, "waits");
    const roleId = randomUUID();
    const role = { name: "Finance", unrestricted: false, memberIds: [] };
    await mira.ask(api.people.saveReadRole, { workspaceId, roleId }, role);
    await mira.ask(api.agents.setRoles, target, {
      reads: [roleId],
      edits: [],
      base: { reads: [], edits: [] },
    });
    const card = await cardOf(jay, run);
    const inside = { workspaceId, conversationId: card.conversationId };
    await expect(outcome(jay.call(api.conversations.read, inside, null))).resolves.toEqual(
      problem(404, "not_found"),
    );
    expect(card).toMatchObject({ canAllowAlways: false, routine: { id } });
    await expect(allow(jay, at, card.id, "routine")).resolves.toMatchObject({
      allowance: "routine",
      routine: { id },
    });
  });

  it("names the right routine on each of many cards, and none on that of a person", async () => {
    const at = await office();
    await askFirst(at, "write_page");
    for (const name of ["One", "Two"]) {
      const id = await addRoutine(at.mira, at, { name, instruction: doing(page(name)) });
      await comeDue(id);
      await untilLast(at.mira, at, id, "waits");
    }
    await tell(at.mira, at, [page("Mine")]);
    const { waiting } = await at.mira.ask(api.inbox.list, { workspaceId: at.workspaceId }, null);
    const names = waiting.map(({ card }) => card.routine?.name ?? "Nobody’s");
    expect(names.toSorted()).toEqual(["Nobody’s", "One", "Two"]);
  });

  it("is not offered to work of a person", async () => {
    const at = await office();
    await askFirst(at, "write_page");
    const id = await addRoutine(at.mira, at, { instruction: PLAIN, when: [FRIDAY] });
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "done");
    await say(at.mira, run, doing(page("Mine")));
    const card = await vi.waitFor(() => cardOf(at.mira, run));
    const target = { workspaceId: at.workspaceId, requestId: card.id };
    const input = { decision: "allow", allowance: "routine" } as const;
    await expect(outcome(at.mira.call(api.requests.decide, target, input))).resolves.toEqual(
      problem(400, "invalid"),
    );
  });
});

it("a shared routine goes on with the account of the company when its owner leaves", async () => {
  const at = await office();
  const mail = await connectMail(at.mira, at);
  const id = await addMailRoutine(at.jay, at, { who: "everyone" });
  await comeDue(id, hoursAgo(1));
  await untilLast(at.jay, at, id, "waits");
  await expect(waitingFor(at.jay, at)).resolves.toHaveLength(1);
  await expect(waitingFor(at.mira, at)).resolves.toEqual([]);

  const target = { workspaceId: at.workspaceId, userId: at.jay.id };
  await at.mira.ask(api.people.remove, target, null);
  await comeDue(id);
  await untilRuns(at.mira, at, id, ["waits", "expired"]);
  const card = await cardOf(at.mira, await untilLast(at.mira, at, id, "waits"));
  await expect(waitingFor(at.mira, at)).resolves.toEqual([card.id]);
  await allow(at.mira, at, card.id);
  await untilLast(at.mira, at, id, "done");
  expect(mail.sent()).toBe(1);
  // What keeps it from its work is theirs too from now on.
  await loseModel(at);
  await comeDue(id, new Date(Date.now() - 1000));
  await untilLast(at.mira, at, id, "failed");
  await expect(troubleOf(at.mira, at, id)).resolves.toMatchObject([{ kind: "failed" }]);
});
