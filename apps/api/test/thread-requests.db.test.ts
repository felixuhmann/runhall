import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { endpoints } from "@company/shared";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  allow,
  askPerson,
  calls,
  decide,
  delegate,
  jay,
  MONTH,
  onlyCard,
  owner,
  team,
} from "./cards.ts";
import {
  holdAnswer,
  DAY,
  holdDeliveries,
  join,
  outcome,
  person,
  read,
  releaseDeliveries,
  say,
  stop,
  stored,
  unrestricted,
  untilBlocked,
  untilRun,
} from "./harness.ts";
import type { Target } from "./harness.ts";
import {
  holdPlace,
  inTime,
  openCard,
  organize,
  organizing,
  pass,
  placeOf,
  threadOf,
} from "./threads.ts";

const waitsForMonth = JSON.stringify({ error: "request_open", requests: ["Which month?"] });
const may = { decision: "answer" as const, answers: ["May"] };
const organizeCall = (input: object) => ({ name: "organize_thread", input });
const snooze = { action: "snooze" as const, until: "2099-01-05T09:00:00.000Z" };

/** Two of them met. One counts, and the other is told, but nothing fails. */
const expectTurn = (response: Response) => {
  expect([200, 409]).toContain(response.status);
};

/** What became of an allowed call. */
async function told(target: Target, id: string) {
  await untilRun(owner, target, "complete");
  const card = (await read(owner, target)).requests.find((it) => it.id === id);
  return [card?.isDone, card?.result];
}

const untilWaiting = (target: Target, isWaiting = true) =>
  vi.waitFor(
    async () => {
      const thread = await threadOf(owner, target);
      expect(thread.isWaiting).toBe(isWaiting);
      return thread;
    },
    { timeout: 15_000, interval: 50 },
  );

describe.concurrent("a thread with a card", () => {
  it("cannot settle while a card is open in it or below, and comes back when one opens", async () => {
    const at = await team();
    // The thread hands over to a copy. That one hands over to one that asks and one that works on.
    const [asking, working] = [randomUUID(), randomUUID()];
    const tasks = [`${asking}\n${calls(askPerson(MONTH))}`, working].map((task) => ({
      title: "Figures",
      task,
    }));
    const copy = holdAnswer(asking, "task");
    const target = await at.ask(calls(delegate(calls({ name: "delegate", input: { tasks } }))));
    await copy.entered;
    const [asks, works] = [holdAnswer(asking, "task"), holdAnswer(working, "task")];
    copy.release();
    await untilRun(owner, target, "complete");
    await organize(owner, target, { action: "snooze", until: inTime(DAY) });
    asks.release();
    await expect(untilWaiting(target)).resolves.toMatchObject({ place: { kind: "active" } });
    expect(await placeOf(owner, at, target)).toEqual({ kind: "active" });
    await expect(outcome(organizing(jay, target, { action: "settle" }))).resolves.toEqual([
      409,
      waitsForMonth,
    ]);

    // Snooze puts the card off. That the copy later waits for it as well is nothing new.
    await organize(owner, target, { action: "snooze", until: inTime(DAY) });
    await expect(read(owner, target)).resolves.toMatchObject({ tasks: [{ state: "working" }] });
    works.release();
    await vi.waitFor(
      async () =>
        expect((await read(owner, target)).tasks).toMatchObject([
          { state: "waiting", reason: "request" },
        ]),
      { timeout: 20_000 },
    );
    await expect(threadOf(owner, target)).resolves.toMatchObject({
      place: { kind: "snoozed" },
      isWaiting: true,
    });

    const [card] = (await read(jay, target)).requests;
    await decide(jay, target, card ?? { id: "" }, may);
    await expect(threadOf(owner, target)).resolves.toMatchObject({
      place: { kind: "active" },
      isWaiting: false,
    });
    // Settling is refused until the results are back and the thread has answered them.
    await vi.waitFor(() => organize(jay, target, { action: "settle" }), {
      timeout: 20_000,
      interval: 100,
    });
    expect(await placeOf(owner, at, target)).toMatchObject({ kind: "settled", by: "Jay" });
    await expect(read(owner, target)).resolves.toMatchObject({
      tasks: [{ open: false }],
      run: { status: "complete" },
    });
  });

  it("does not settle by itself while a card is open", async () => {
    const at = await team();
    const target = await at.ask(calls(askPerson(MONTH)));
    const card = await onlyCard(target);
    await pass(target, 8 * DAY);
    expect(await placeOf(owner, at, target)).toEqual({ kind: "active" });
    await decide(owner, target, card, may);
    await untilRun(owner, target, "complete");
    expect(await placeOf(owner, at, target)).toEqual({ kind: "active" });
    await pass(target, 8 * DAY);
    expect(await placeOf(owner, at, target)).toMatchObject({ kind: "settled", by: null });
  });

  it("tells an agent which card keeps its thread open", async () => {
    const at = await team();
    const target = await at.ask(
      calls(askPerson(MONTH), organizeCall({ action: "settle" }), organizeCall({ action: "wake" })),
    );
    await onlyCard(target);
    const { events } = await read(owner, target);
    expect(events).toContainEqual(
      expect.objectContaining({
        change: {
          kind: "organized",
          isDone: false,
          text: "Not settled: “Which month?” still waits for the answer of a person.",
        },
      }),
    );
    expect(await placeOf(owner, at, target)).toEqual({ kind: "active" });
  });

  it("does exactly what the card says when the tool is on Ask", async () => {
    const at = await team();
    await at.setRule("ask", "on", at.agentId, "organize_thread");

    const assigned = await at.ask(calls(organizeCall({ action: "assign", person: "jay" })));
    const assign = await onlyCard(assigned);
    const { question } = await threadOf(owner, assigned);
    expect(assign.title).toBe("Assign a thread");
    await expect(
      owner.ask(
        endpoints.requestContent,
        { workspaceId: assigned.workspaceId, requestId: assign.id },
        null,
      ),
    ).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "Thread", value: question },
        { name: "New owner", value: "Jay" },
        { name: "Instead of", value: "Mira" },
      ],
    });
    expect((await threadOf(owner, assigned)).owners).toMatchObject([{ name: "Mira" }]);
    await allow(jay, assigned, assign);
    expect(await told(assigned, assign.id)).toEqual([true, "Owners now: Jay."]);
    expect((await threadOf(owner, assigned)).owners).toMatchObject([{ name: "Jay" }]);

    // Its own card is no longer open once someone allows it.
    const settled = await at.ask(calls(organizeCall({ action: "settle" })));
    const settle = await onlyCard(settled);
    await allow(owner, settled, settle);
    expect(await told(settled, settle.id)).toEqual([
      true,
      "It settles when this reply ends. A new message before that cancels it.",
    ]);
    expect(await placeOf(owner, at, settled)).toMatchObject({ kind: "settled", by: "Research" });

    // Someone gave the thread another name since, so the card shows something else.
    const renamed = await at.ask(calls(organizeCall({ action: "rename", title: "Payroll" })));
    const rename = await onlyCard(renamed);
    await organize(owner, renamed, { action: "rename", title: "Bonuses", base: null });
    await allow(owner, renamed, rename);
    const [isDone, result] = await told(renamed, rename.id);
    expect([isDone, result]).toEqual([false, expect.stringContaining("Nothing was changed.")]);
    expect((await threadOf(owner, renamed)).title).toBe("Bonuses");
  });

  it("stays open for the others when the one it asks leaves, who then owns nothing", async () => {
    const { ask, workspaceId, agentId } = await team();
    const question = { name: "ask_person", input: { questions: [MONTH], person: "Jay" } };
    const target = await ask(calls(question), agentId, jay);
    await expect(onlyCard(target)).resolves.toMatchObject({ asked: "Jay", state: "open" });
    expect((await threadOf(owner, target)).owners).toMatchObject([{ name: "Jay" }]);
    await owner.ask(endpoints.removeMember, { workspaceId, userId: jay.id }, null);
    const card = await onlyCard(target);
    expect(card).toMatchObject({ asked: null, state: "open" });
    await expect(threadOf(owner, target)).resolves.toMatchObject({
      owners: [{ name: "Mira" }],
      isWaiting: true,
    });
    await expect(decide(owner, target, card, may)).resolves.toMatchObject({ state: "answered" });
  });

  // Its six rounds can take close to a minute on a busy computer.
  it("takes turns with cards, decisions, results and Stop", { timeout: 240_000 }, async () => {
    const at = await team();
    for (let round = 0; round < 6; round += 1) {
      const pause = () => sleep(round * 8);
      // A decision brings the thread back, whether the snooze came before it or saw an older thread.
      const asked = await at.ask(calls(askPerson(MONTH)));
      const card = await onlyCard(asked);
      const { revision: base } = await threadOf(owner, asked);
      const [snoozed, settled] = await Promise.all([
        pause().then(() => organizing(jay, asked, { ...snooze, base })),
        organizing(jay, asked, { action: "settle", base }),
        decide(owner, asked, card, may),
      ]);
      expectTurn(snoozed);
      expect(settled.status).toBe(409);
      expect((await threadOf(owner, asked)).place.kind).toBe("active");

      // So does a card that opens, here in a task. The thread is never away while it waits unseen.
      const words = randomUUID();
      const first = holdAnswer(words);
      const target = await at.ask(calls(delegate(`${words} ${calls(askPerson(MONTH))}`)));
      await first.entered;
      const second = holdAnswer(words);
      first.release();
      await second.entered;
      await untilRun(owner, target, "complete");
      const { revision } = await threadOf(owner, target);
      second.release();
      await pause();
      expectTurn(await organizing(jay, target, { ...snooze, base: revision }));
      expect((await untilWaiting(target)).place.kind).toBe("active");

      // The results come back, and nobody settles the thread above work that goes on.
      const [open] = (await read(owner, target)).requests;
      await decide(owner, target, open ?? { id: "" }, may);
      for (let tries = 0; tries < 5; tries += 1) {
        const response = await organizing(jay, target, { action: "settle" });
        expectTurn(response);
        const { tasks, run } = await read(owner, target);
        const isDone = run.status === "complete" && !tasks.some((task) => task.open);
        expect(isDone || !response.ok).toBe(true);
      }

      const working = await at.ask(calls(delegate("Wait forever")));
      await untilRun(owner, working, "complete");
      const [stopped, put] = await Promise.all([
        stop(owner, working),
        pause().then(() => organizing(jay, working, { action: "settle" })),
      ]);
      expect(stopped.run.status).toBe("stopped");
      expectTurn(put);
    }
  });

  it("sees a card that opened while Settle waited for its turn", async () => {
    const at = await team();
    const [target, below] = [await at.ask("Which month?"), await at.ask("The one below.")];
    await untilRun(owner, target, "complete");
    await untilRun(owner, below, "complete");
    const settled = await unrestricted(async (tx) => {
      await holdPlace(tx, target);
      const settling = outcome(organizing(owner, target, { action: "settle" }));
      await untilBlocked(tx);
      const { requestId } = await openCard(tx, below, at.agentId);
      const { workspaceId, conversationId } = target;
      await tx.requestThread.create({
        data: { workspaceId, requestId, conversationId, step: 2, isOrigin: false },
      });
      return [settling];
    });
    await expect(settled[0]).resolves.toEqual([409, waitsForMonth]);
  });

  it("goes to nobody but the person on the card, also not to another one of the same name", async () => {
    const at = await team();
    await at.setRule("ask", "on", at.agentId, "organize_thread");
    const jane = await person("Jane");
    await join(owner, at.workspaceId, jane);
    const target = await at.ask(calls(organizeCall({ action: "assign", person: "Jane" })));
    const card = await onlyCard(target);
    await owner.ask(endpoints.removeMember, { workspaceId: at.workspaceId, userId: jane.id }, null);
    await join(owner, at.workspaceId, await person("Jane"));
    await allow(owner, target, card);
    expect(await told(target, card.id)).toEqual([
      false,
      expect.stringContaining("Nothing was changed."),
    ]);
    expect((await threadOf(owner, target)).owners).toMatchObject([{ userId: owner.id }]);
  });

  it("stays put off when someone sends the same answer again", async () => {
    const at = await team();
    const target = await at.ask(calls(askPerson(MONTH)));
    const card = await onlyCard(target);
    await decide(owner, target, card, may);
    await untilRun(owner, target, "complete");
    const snoozed = await organize(jay, target, { action: "snooze", until: inTime(DAY) });
    await decide(owner, target, card, may);
    await expect(threadOf(jay, target)).resolves.toEqual(snoozed);
  });

  it("is not settled by an agent over words it has not seen", async () => {
    const at = await team();
    const unseen = "a person wrote in it after your last look. Ask whether it is done.";
    const other = await at.ask("Continue.");
    await untilRun(owner, other, "complete");
    const settle = { action: "settle" };
    const settleOther = { ...settle, threadId: other.conversationId };
    const words = randomUUID();
    const held = holdAnswer(words);
    const target = await at.ask(
      `${words} ${calls(organizeCall(settle), organizeCall(settleOther))}`,
    );
    await held.entered;
    await say(jay, target, "Do not settle this after all");
    await say(jay, other, "Continue. This one neither");
    held.release();
    const { events } = await untilRun(owner, target, "complete");
    const changes = events.flatMap((it) =>
      it.kind === "result" && it.change?.kind === "organized" ? [it.change] : [],
    );
    expect(changes).toMatchObject([
      { isDone: false, text: `Not settled: ${unseen}` },
      { isDone: false, text: expect.stringContaining(`Not settled: ${unseen}`) },
    ]);
    expect(await placeOf(owner, at, target)).toEqual({ kind: "active" });

    // Someone can also write while a card waits for its answer.
    await untilRun(owner, other, "complete");
    await at.setRule("ask", "on", at.agentId, "organize_thread");
    const asked = await at.ask(calls(organizeCall(settleOther)));
    const card = await onlyCard(asked);
    await say(jay, other, "Continue. Not yet");
    await untilRun(owner, other, "complete");
    await allow(owner, asked, card);
    expect(await told(asked, card.id)).toEqual([false, expect.stringContaining(unseen)]);
    expect((await threadOf(owner, other)).place).toEqual({ kind: "active" });
  });

  it("settles as its agent wanted only once the results are written up", async () => {
    const at = await team();
    const writing = async () => {
      const words = randomUUID();
      const first = holdAnswer(words);
      const target = await at.ask(
        `${words} ${calls(organizeCall({ action: "settle" }), delegate("Wait 1"))}`,
      );
      await first.entered;
      const second = holdAnswer(words);
      first.release();
      await second.entered;
      await expect(threadOf(owner, target)).resolves.toMatchObject({
        status: "running",
        place: { kind: "active" },
      });
      return { target, release: second.release };
    };
    const one = await writing();
    one.release();
    await untilRun(owner, one.target, "complete");
    expect((await threadOf(owner, one.target)).place).toMatchObject({ kind: "settled" });
    const other = await writing();
    await stop(jay, other.target);
    other.release();
    expect((await threadOf(owner, other.target)).place).toEqual({ kind: "active" });
  });

  it("allows for always while another card of the agent opens", async () => {
    const at = await team();
    const words = randomUUID();
    const above = holdAnswer(words);
    const target = await at.ask(calls(delegate(`${words} ${calls(delegate("Wait 50"))}`)));
    await above.entered;
    const below = holdAnswer(words);
    above.release();
    try {
      await below.entered;
      await untilRun(owner, target, "complete");
      await at.setRule("ask");
      await say(owner, target, calls(delegate("Wait 50")));
      const card = await onlyCard(target);
      // Whoever takes the place of the thread before the rule would wait for the other one forever.
      const [allowed] = await unrestricted(async (tx) => {
        await holdPlace(tx, target);
        const allowing = allow(owner, target, card, "always");
        await untilBlocked(tx);
        below.release();
        await untilBlocked(tx, 2);
        return [allowing];
      });
      await expect(allowed).resolves.toMatchObject({ state: "allowed" });
      await vi.waitFor(
        async () =>
          expect((await read(owner, target)).tasks.map((task) => task.open)).toEqual([
            false,
            false,
          ]),
        { timeout: 20_000, interval: 50 },
      );
      // A worker that has to begin again after a deadlock takes the run a second time.
      const { runs } = await stored(at.workspaceId);
      expect(new Set(runs.map(({ claim }) => claim))).toEqual(new Set([1]));
    } finally {
      above.release();
      below.release();
    }
  });
});

describe("a thread whose task waited for an answer", () => {
  it("cannot settle once work further down goes on, before the tasks between heard of it", async () => {
    const at = await team();
    const words = randomUUID();
    const target = await at.ask(
      calls(delegate(calls(delegate(`${words} ${calls(askPerson(MONTH))}`)))),
    );
    await vi.waitFor(
      async () =>
        expect((await read(owner, target)).tasks).toMatchObject([
          { state: "waiting", reason: "request" },
        ]),
      { timeout: 20_000, interval: 100 },
    );
    const [card] = (await read(owner, target)).requests;
    const held = holdAnswer(words);
    await holdDeliveries();
    try {
      await decide(owner, target, card ?? { id: "" }, may);
      await held.entered;
      await expect(read(owner, target)).resolves.toMatchObject({ tasks: [{ state: "waiting" }] });
      await expect(outcome(organizing(jay, target, { action: "settle" }))).resolves.toEqual([
        409,
        JSON.stringify({ error: "still_working", agents: ["Research"] }),
      ]);
      await expect(threadOf(owner, target)).resolves.toMatchObject({ status: "running" });
    } finally {
      held.release();
      await releaseDeliveries();
    }
  });
});
