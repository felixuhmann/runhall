import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { ThreadModel } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { bareDevice, listen, stepOf, untilOffered } from "./devices.ts";
import {
  holdAnswer,
  outcome,
  problem,
  read,
  requestsAbout,
  say,
  stop,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import {
  addRoutine,
  ask,
  askToComeBack,
  bringForward,
  changeTo,
  comeDue,
  control,
  doing,
  FRIDAY,
  look,
  office,
  onceIn,
  PLAIN,
  question,
  routineOf,
  runNow,
  save,
  tell,
  told,
  untilLast,
  untilRuns,
} from "./routines.ts";
import type { Office } from "./routines.ts";
import { HOUR, inTime, listOf, organize, threadOf } from "./threads.ts";

beforeAll(async () => {
  await work();
  await work();
});

const flag = { name: "flag_result", input: { line: "The invoice is paid" } };
const more = save({ name: "More", instruction: PLAIN, when: [FRIDAY] });
const kindsIn = async (who: Person, target: Target) =>
  (await read(who, target)).events.map(({ kind }) => kind);
const routinesOf = (who: Person, at: Office) =>
  who.ask(endpoints.agentRoutines, at.agentOf(), null);
const runsOf = (routineId: string) =>
  unrestricted((tx) => tx.routineRun.count({ where: { routineId } }));
const isActive = async (who: Person, at: Office, { conversationId }: Target) =>
  (await listOf(who, at, "active")).conversations.some(({ id }) => id === conversationId);
/** What the agent was told in the one new thread that asks for these calls. */
const answered = async (...[who, at, calls, setting]: Parameters<typeof tell>) =>
  (await tell(who, at, calls, setting)).map(({ text }) => text).join("\n");

describe.concurrent("an agent that comes back once", () => {
  it("answers one time in the same thread, and is finished", async () => {
    const at = await office();
    const words = `Is the invoice paid ${randomUUID()}?`;
    const { id, target } = await askToComeBack(at.jay, at, { instruction: words });
    const waiting = await routineOf(at.jay, at, id);
    expect(waiting).toMatchObject({
      state: "on",
      isShared: false,
      answersIn: target.conversationId,
      runsLeft: null,
      when: [{ on: "once" }],
    });
    await expect(threadOf(at.jay, target)).resolves.toMatchObject({
      routine: null,
      returns: [{ id, name: "Look again", nextAt: waiting.nextAt }],
    });
    await look();
    expect(await runsOf(id)).toBe(0);

    const before = await kindsIn(at.jay, target);
    await bringForward(id);
    await Promise.all([look(), look(), look()]);
    const run = await untilLast(at.jay, at, id, "done");
    expect(run.conversationId).toBe(target.conversationId);
    await look();
    expect(await kindsIn(at.jay, target)).toEqual([...before, "routine", "step"]);
    const { events } = await read(at.jay, target);
    expect(events.at(-2)).toMatchObject({ kind: "routine", text: words, isBack: true });
    const { state, nextAt, runs } = await routineOf(at.jay, at, id);
    expect({ state, nextAt, runs: runs.length }).toEqual({
      state: "finished",
      nextAt: null,
      runs: 1,
    });
    await expect(threadOf(at.jay, target)).resolves.toMatchObject({ routine: null, returns: [] });

    // It sees the whole conversation, and that nothing follows.
    const heard = requestsAbout(words)
      .map(({ body }) => JSON.stringify(body))
      .findLast((body) => body.includes("You are back in this thread."));
    expect(heard).toContain("Please.");
    expect(heard).toContain("This is its last run");
  });

  it("does nothing after Cancel, also when its time has come, and can be turned on again", async () => {
    const at = await office();
    const words = `At work ${randomUUID()}.`;
    const { id, target } = await askToComeBack(at.jay, at);
    await expect(changeTo(at.jay, at, id, "stop")).resolves.toMatchObject({
      state: "finished",
      nextAt: null,
    });
    await expect(threadOf(at.jay, target)).resolves.toMatchObject({ returns: [] });
    await expect(changeTo(at.jay, at, id, "resume")).resolves.toMatchObject({ state: "on" });

    // Its time passes while the thread works, and then it is cancelled.
    const held = holdAnswer(words);
    await say(at.jay, target, words);
    await held.entered;
    await bringForward(id);
    await look();
    await changeTo(at.jay, at, id, "stop");
    held.release();
    await untilRun(at.jay, target, "complete");
    await look();
    expect(await runsOf(id)).toBe(0);
    await expect(kindsIn(at.jay, target)).resolves.not.toContain("routine");
    const target409 = { workspaceId: at.workspaceId, routineId: id };
    await expect(
      outcome(at.jay.call(endpoints.changeRoutine, target409, { change: "resume" })),
    ).resolves.toEqual(problem(409, "nothing_left"));
  });

  it("comes back where the model of the thread is, also on the computer of a person", async () => {
    const at = await office();
    const { origin } = await listen();
    const device = await bareDevice(at.jay, at.workspaceId, { origin, model: "bare" });
    const line = await device.dial();
    await untilOffered(at.jay, at.workspaceId);
    const model: ThreadModel = { deviceId: device.requestId, harness: "scripted", model: "bare" };
    const target = { workspaceId: at.workspaceId, conversationId: randomUUID() };
    const asked = { files: [], skills: [], agentId: at.agentId, shared: false, model };
    await at.jay.ask(api.conversations.ask, target, {
      ...asked,
      question: "Look again in an hour.",
    });
    const first = await line.begin();
    const input = { name: "Look again", instruction: PLAIN, when: [onceIn(60)] };
    first.say(2, stepOf("", { callId: "one", tool: "save_routine", input }));
    await line.next("result");
    first.say(3, stepOf("I will."));
    await untilRun(at.jay, target, "complete");
    const [change] = await told(at.jay, target);
    expect(change?.text).toContain("Its runs use the computer of this person and their plan.");
    const id = change?.routine?.id ?? "";
    // It is where its thread is, so nothing of its own says so.
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ computer: null });

    await bringForward(id);
    await look();
    const second = await line.begin();
    expect(JSON.stringify(second.begin)).toContain("You are back in this thread.");
    second.say(2, stepOf("It is paid."));
    await expect(untilLast(at.jay, at, id, "done")).resolves.toMatchObject(target);
    expect((await read(at.jay, target)).events.at(-1)).toMatchObject({ text: "It is paid." });
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ state: "finished" });
  });
});

describe.concurrent("a routine with a number of runs", () => {
  const twice = { when: [FRIDAY], runs: 2, answersIn: "this_thread" };

  it("counts each time that brings one, and is finished after the last", async () => {
    const at = await office();
    const { id, target } = await askToComeBack(at.jay, at, twice);
    // By hand is not one of them.
    await runNow(at.jay, at, id);
    await untilRuns(at.jay, at, id, ["done"]);
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ runsLeft: 2 });
    await comeDue(id);
    await untilRuns(at.jay, at, id, ["done", "done"]);
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ state: "on", runsLeft: 1 });
    await comeDue(id);
    await untilRuns(at.jay, at, id, ["done", "done", "done"]);
    const { state, runsLeft, nextAt, runs } = await routineOf(at.jay, at, id);
    expect({ state, runsLeft, nextAt }).toEqual({ state: "finished", runsLeft: 0, nextAt: null });
    expect(new Set(runs.map((run) => run.conversationId))).toEqual(
      new Set([target.conversationId]),
    );
    await expect(
      answered(at.jay, at, [control(id, "resume"), save({ routineId: id, name: "Again" })]),
    ).resolves.toContain("has no run or no start left");
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ name: "Again", state });

    await tell(at.jay, at, [save({ routineId: id, runs: 3 })]);
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ state: "on", runsLeft: 3 });
  });

  it("does not count a time that is skipped", async () => {
    const at = await office();
    const words = `Slowly ${randomUUID()}.`;
    const { id } = await askToComeBack(at.jay, at, { ...twice, instruction: words });
    const held = holdAnswer(words);
    await comeDue(id);
    await held.entered;
    await comeDue(id);
    await untilRuns(at.jay, at, id, ["skipped", "working"]);
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ state: "on", runsLeft: 1 });
    held.release();
  });

  it("begins beside an open card of its last run, and knows each start by itself", async () => {
    const at = await office();
    const input = { ...twice, instruction: doing(question) };
    const { id, target } = await askToComeBack(at.jay, at, input);
    await comeDue(id);
    await untilRuns(at.jay, at, id, ["waits"]);
    const requestId = (await read(at.jay, target)).requests[0]?.id ?? "";
    const other = { questions: [{ question: "Which year?", choices: [] }] };
    const instruction = doing({ ...question, input: other });
    await tell(at.jay, at, [save({ routineId: id, instruction })]);
    await comeDue(id);
    await untilRuns(at.jay, at, id, ["waits", "waits"]);
    const { workspaceId } = at;
    const answer = { decision: "answer" as const, answers: ["May"] };
    await at.jay.ask(api.requests.decide, { workspaceId, requestId }, answer);
    await untilRuns(at.jay, at, id, ["waits", "done"]);
    const { requests } = await read(at.jay, target);
    expect(requests.map(({ state }) => state)).toEqual(["answered", "open"]);
  });

  it("knows the start whose card is answered after a newer one", async () => {
    const at = await office();
    const { workspaceId } = at;
    const { id, target } = await askToComeBack(at.jay, at, { instruction: doing(question) });
    await runNow(at.jay, at, id);
    await untilRuns(at.jay, at, id, ["waits"]);
    const requestId = (await read(at.jay, target)).requests[0]?.id ?? "";
    await tell(at.jay, at, [save({ routineId: id, instruction: PLAIN })]);
    await runNow(at.jay, at, id);
    await untilRuns(at.jay, at, id, ["done", "waits"]);

    const month = `June ${randomUUID()}`;
    const held = holdAnswer(month);
    const answer = { decision: "answer" as const, answers: [month] };
    await at.jay.ask(api.requests.decide, { workspaceId, requestId }, answer);
    await held.entered;
    await untilRuns(at.jay, at, id, ["done", "working"]);
    await stop(at.jay, target);
    await untilRuns(at.jay, at, id, ["done", "stopped"]);
    held.release();
    const { runs } = await routineOf(at.jay, at, id);
    expect(runs.map(({ state }) => state)).toEqual(["done", "stopped"]);
  });

  it("opens new threads when it has several, also when each comes only once", async () => {
    const at = await office();
    const { id } = await askToComeBack(at.jay, at, { when: [onceIn(60), onceIn(120)] });
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ answersIn: null });
    const last = await askToComeBack(at.jay, at, { when: [onceIn(60), onceIn(120)], runs: 1 });
    await expect(routineOf(at.jay, at, last.id)).resolves.toMatchObject({
      answersIn: last.target.conversationId,
    });
  });

  it("answers where someone asked for it when it has only one", async () => {
    const at = await office();
    const { id, target } = await askToComeBack(at.jay, at, { when: [FRIDAY], runs: 1 });
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({
      answersIn: target.conversationId,
      runsLeft: 1,
    });
  });
});

describe.concurrent("the thread to which a routine comes back", () => {
  it("ends its own work first, and the time stays", async () => {
    const at = await office();
    const words = `At work ${randomUUID()}.`;
    const { id, target } = await askToComeBack(at.jay, at);
    const held = holdAnswer(words);
    await say(at.jay, target, words);
    await held.entered;
    await bringForward(id);
    await look();
    expect(await runsOf(id)).toBe(0);
    await expect(threadOf(at.jay, target)).resolves.toMatchObject({ returns: [{ id }] });
    const start = { workspaceId: at.workspaceId, routineId: id };
    await expect(
      outcome(at.jay.call(endpoints.startRoutine, start, { runId: randomUUID() })),
    ).resolves.toEqual(problem(409, "already_running"));
    held.release();
    await untilRun(at.jay, target, "complete");
    await look();
    await untilLast(at.jay, at, id, "done");
    const kinds = await kindsIn(at.jay, target);
    // The answer to the person stands before the return.
    expect(kinds.slice(-4)).toEqual(["question", "step", "routine", "step"]);
  });

  it("keeps the work of a person that is paused, until they stop it", async () => {
    const at = await office();
    const { id, target } = await askToComeBack(at.jay, at);
    const { connectionId, model: name } = at.model;
    const { workspaceId } = at;
    // Its model goes while it works, so it cannot go on after its call.
    const words = `At work ${randomUUID()}.`;
    const held = holdAnswer(words);
    await say(at.jay, target, `${words}\n${doing({ name: "find_routines", input: {} })}`);
    await held.entered;
    await at.mira.ask(api.models.remove, { workspaceId, connectionId }, { name });
    held.release();
    await untilRun(at.jay, target, "paused");
    await bringForward(id);
    await look();
    expect(await runsOf(id)).toBe(0);
    await stop(at.jay, target);
    await look();
    // It finds the same trouble, and says so as every work does.
    await untilLast(at.jay, at, id, "failed");
    expect(await runsOf(id)).toBe(1);
  });

  it("keeps an open card, whose work stays that of its person", async () => {
    const at = await office();
    await at.mira.ask(
      api.agentTools.set,
      { ...at.agentOf(), tool: "write_page" },
      { rule: "ask", base: "on" },
    );
    const page = {
      name: "write_page",
      input: { title: "Figures", body: "None.", readers: "everyone" },
    };
    const words = `Please.\nThen: ${JSON.stringify([more])}`;
    const come = save({ name: "Look again", instruction: PLAIN, when: [onceIn(60)] });
    const target = await ask(at.jay, at, [come, page], { words });
    await untilRun(at.jay, target, "complete");
    const [routine] = await routinesOf(at.jay, at);
    const id = routine?.id ?? "";
    await bringForward(id);
    await look();
    // How the run went leaves out the card, which is not of the routine.
    await untilLast(at.jay, at, id, "done");
    const [card] = (await read(at.jay, target)).requests;
    expect(card?.state).toBe("open");

    // What goes on after it is still what Jay asked for, so it may add a routine.
    await at.jay.ask(
      api.requests.decide,
      { workspaceId: at.workspaceId, requestId: card?.id ?? "" },
      { decision: "allow", allowance: "once" },
    );
    await vi.waitFor(async () => expect(await routinesOf(at.jay, at)).toHaveLength(2), {
      timeout: 40_000,
      interval: 100,
    });
  });

  it("does not wait for a task that a person asked for there", async () => {
    const at = await office();
    const { id, target } = await askToComeBack(at.jay, at);
    const words = `Long task ${randomUUID()}.`;
    const held = holdAnswer(words, "task");
    const tasks = [{ title: "Long", task: words }];
    await say(at.jay, target, doing({ name: "delegate", input: { tasks } }));
    await held.entered;
    await untilRun(at.jay, target, "complete");
    await bringForward(id);
    await look();
    await untilLast(at.jay, at, id, "done");
    const { tasks: left } = await read(at.jay, target);
    expect(left).toMatchObject([{ title: "Long", state: "working" }]);
    held.release();
  });

  it.each(["settled", "snoozed"] as const)(
    "stays %s, unless its agent has something to say",
    async (place) => {
      const at = await office();
      const quiet = await askToComeBack(at.jay, at);
      const loud = await askToComeBack(at.jay, at, { instruction: doing(flag) });
      for (const { target } of [quiet, loud]) {
        await organize(
          at.jay,
          target,
          place === "settled" ? { action: "settle" } : { action: "snooze", until: inTime(HOUR) },
        );
      }
      for (const { id } of [quiet, loud]) {
        await bringForward(id);
      }
      await look();
      await untilLast(at.jay, at, quiet.id, "done");
      await untilLast(at.jay, at, loud.id, "done");
      expect((await threadOf(at.jay, quiet.target)).place.kind).toBe(place);
      await expect(isActive(at.jay, at, loud.target)).resolves.toBe(true);
      const inbox = await at.jay.ask(endpoints.inbox, { workspaceId: at.workspaceId }, null);
      expect(JSON.stringify(inbox)).toContain("The invoice is paid");
    },
  );

  it("stays settled while its agent works without a word, also in a task", async () => {
    const at = await office();
    const [words, task] = [`Slowly ${randomUUID()}.`, `Task now ${randomUUID()}.`];
    const tasks = [{ title: "Look", task }];
    for (const [instruction, hold] of [
      [words, () => holdAnswer(words)],
      [doing({ name: "delegate", input: { tasks } }), () => holdAnswer(task, "task")],
    ] as const) {
      const { id, target } = await askToComeBack(at.jay, at, { instruction });
      await organize(at.jay, target, { action: "settle" });
      const held = hold();
      await bringForward(id);
      await look();
      await held.entered;
      await untilLast(at.jay, at, id, "working");
      expect((await threadOf(at.jay, target)).place.kind).toBe("settled");
      await expect(isActive(at.jay, at, target)).resolves.toBe(false);
      held.release();
      await untilLast(at.jay, at, id, "done");
      expect((await threadOf(at.jay, target)).place.kind).toBe("settled");
    }
  });

  it("is settled by its agent when that has come back and is done", async () => {
    const at = await office();
    const settle = { name: "organize_thread", input: { action: "settle" } };
    const { id, target } = await askToComeBack(at.jay, at, { instruction: doing(settle) });
    await bringForward(id);
    await look();
    await untilLast(at.jay, at, id, "done");
    expect((await threadOf(at.jay, target)).place.kind).toBe("settled");
  });

  it("goes on when its routine is deleted or cancelled, because it was there before", async () => {
    const at = await office();
    for (const end of ["delete", "stop"] as const) {
      const words = `Slowly ${randomUUID()}.`;
      const { id, target } = await askToComeBack(at.jay, at, { instruction: words });
      const held = holdAnswer(words);
      await bringForward(id);
      await look();
      await held.entered;
      if (end === "delete") {
        const which = { workspaceId: at.workspaceId, routineId: id };
        await at.jay.ask(endpoints.deleteRoutine, which, null);
      } else {
        await changeTo(at.jay, at, id, end);
      }
      expect((await read(at.jay, target)).run.status).toBe("running");
      held.release();
      await untilRun(at.jay, target, "complete");
      await expect(threadOf(at.jay, target)).resolves.toMatchObject({ returns: [] });
    }
  });

  it("goes on also in a thread where only an agent wrote for a person", async () => {
    const at = await office();
    const words = `Slowly ${randomUUID()}.`;
    const text = doing(save({ name: "Look again", instruction: words, when: [onceIn(60)] }));
    await tell(at.jay, at, [{ name: "start_thread", input: { text } }]);
    await vi.waitFor(async () => expect(await routinesOf(at.jay, at)).toHaveLength(1), {
      timeout: 20_000,
      interval: 100,
    });
    const [{ id, answersIn } = { id: "", answersIn: null }] = await routinesOf(at.jay, at);
    const target = { workspaceId: at.workspaceId, conversationId: answersIn ?? "" };
    await untilRun(at.jay, target, "complete");
    const held = holdAnswer(words);
    await bringForward(id);
    await look();
    await held.entered;
    await changeTo(at.jay, at, id, "stop");
    expect((await read(at.jay, target)).run.status).toBe("running");
    held.release();
    await untilRun(at.jay, target, "complete");
  });

  it("belongs also to whoever asks there, so that they hear of it", async () => {
    const at = await office();
    const target = await ask(at.mira, at, [], { words: "Hello. Continue.", shared: true });
    await untilRun(at.mira, target, "complete");
    const come = save({ name: "Look again", instruction: doing(flag), when: [onceIn(60)] });
    await say(at.jay, target, `Calls: ${JSON.stringify([come])}`);
    await untilRun(at.jay, target, "complete");
    const { owners, returns } = await threadOf(at.mira, target);
    expect(new Set(owners.map(({ userId }) => userId))).toEqual(new Set([at.mira.id, at.jay.id]));
    const id = returns[0]?.id ?? "";
    await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({ isShared: true });
    await bringForward(id);
    await look();
    await untilLast(at.jay, at, id, "done");
    const inbox = await at.jay.ask(endpoints.inbox, { workspaceId: at.workspaceId }, null);
    expect(JSON.stringify(inbox)).toContain("The invoice is paid");
    const { runs } = await stored(at.workspaceId);
    const last = runs.findLast((run) => run.conversationId === target.conversationId);
    expect(last?.forId).toBe(at.jay.id);
  });

  it("gets no other owner from a change of the routine", async () => {
    const at = await office();
    const { id, target } = await askToComeBack(at.mira, at, {}, { shared: true });
    await organize(at.mira, target, { action: "assign", userId: at.jay.id });
    await say(at.jay, target, doing(save({ routineId: id, when: [onceIn(45)] })));
    await untilRun(at.jay, target, "complete");
    expect((await told(at.jay, target)).at(-1)).toMatchObject({ did: "changed" });
    const { owners } = await threadOf(at.jay, target);
    expect(owners.map(({ userId }) => userId)).toEqual([at.jay.id]);
  });
});

describe.concurrent("an agent cannot", () => {
  it("plan its own next return when it comes back", async () => {
    const at = await office();
    const again = save({ name: "Once more", instruction: PLAIN, when: [onceIn(120)] });
    const { id, target } = await askToComeBack(at.jay, at, {
      instruction: doing(
        again,
        save({ routineId: "00000000-0000-4000-8000-000000000000", runs: 5 }),
      ),
    });
    await bringForward(id);
    await look();
    await untilLast(at.jay, at, id, "done");
    await expect(routinesOf(at.jay, at)).resolves.toMatchObject([{ id, state: "finished" }]);
    const { log } = await stored(at.workspaceId);
    const refused = log.filter(
      (event) =>
        event.conversationId === target.conversationId &&
        event.kind === "result" &&
        JSON.stringify(event).includes("you cannot add or change one here"),
    );
    expect(refused).toHaveLength(2);

    // A person can ask for it there.
    await say(at.jay, target, `Calls: ${JSON.stringify([again])}`);
    await untilRun(at.jay, target, "complete");
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(2);
  });

  it("run itself in the thread where it works, or in one that is busy", async () => {
    const at = await office();
    const { id, target } = await askToComeBack(at.jay, at);
    await say(at.jay, target, `Calls: ${JSON.stringify([control(id, "run_now")])}`);
    await untilRun(at.jay, target, "complete");
    expect((await told(at.jay, target)).at(-1)?.text).toContain("Do its work here instead.");

    const words = `At work ${randomUUID()}.`;
    const held = holdAnswer(words);
    await say(at.jay, target, words);
    await held.entered;
    await expect(answered(at.jay, at, [control(id, "run_now")])).resolves.toContain(
      "or other work in the thread where it answers, is not over yet",
    );
    held.release();
    await untilRun(at.jay, target, "complete");
    await expect(answered(at.jay, at, [control(id, "run_now")])).resolves.toContain(
      "Started “Look again” in the thread where it answers.",
    );
    await expect(untilLast(at.jay, at, id, "done")).resolves.toMatchObject(target);
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ state: "on" });
  });

  it("answer where others read than those who see the routine, or in a task", async () => {
    const at = await office();
    const once = { name: "Look again", instruction: PLAIN, when: [onceIn(60)] };
    await expect(answered(at.jay, at, [save({ ...once, who: "everyone" })])).resolves.toContain(
      "It answers in one thread, so it has to be for whoever reads that.",
    );
    await expect(routinesOf(at.jay, at)).resolves.toEqual([]);

    const calls = [save({ ...once, answersIn: "this_thread" }), save(once)];
    const task = { title: "Add", task: `Task now.\nCalls: ${JSON.stringify(calls)}` };
    await ask(at.jay, at, [{ name: "delegate", input: { tasks: [task] } }]);
    await vi.waitFor(
      async () => {
        const all = await routinesOf(at.jay, at);
        expect(all.map(({ name, answersIn }) => [name, answersIn])).toEqual([["Look again", null]]);
      },
      { timeout: 40_000, interval: 100 },
    );
  });

  it("change where a routine answers, or say where the thread of one runs", async () => {
    const at = await office();
    const { id, target } = await askToComeBack(at.jay, at);
    const fresh = await addRoutine(at.jay, at);
    const answers = await tell(at.jay, at, [
      save({ routineId: id, answersIn: "new_threads" }),
      save({ routineId: id, answersIn: "this_thread" }),
      save({ routineId: fresh, answersIn: "this_thread" }),
      save({ routineId: id, where: "this_computer" }),
    ]);
    for (const { routine, text } of answers.slice(0, 3)) {
      expect(routine).toBeNull();
      expect(text).toContain(
        "Where a routine answers is chosen when it is added and never changes.",
      );
    }
    expect(answers[3]).toMatchObject({ routine: null });
    expect(answers[3]?.text).toContain("runs where that thread does");
    const { conversationId } = target;
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ answersIn: conversationId });
    await expect(routineOf(at.jay, at, fresh)).resolves.toMatchObject({ answersIn: null });

    // To say what is so already changes nothing.
    await say(at.jay, target, doing(save({ routineId: id, answersIn: "this_thread" })));
    await untilRun(at.jay, target, "complete");
    expect((await told(at.jay, target)).at(-1)).toMatchObject({ did: "changed" });
  });

  it("come back at a time that has passed", async () => {
    const at = await office();
    await expect(
      answered(at.jay, at, [save({ name: "Late", instruction: PLAIN, when: [onceIn(-5)] })]),
    ).resolves.toMatch(/^It is .+ now\. Give a time after that/u);
    await expect(routinesOf(at.jay, at)).resolves.toEqual([]);
  });
});
