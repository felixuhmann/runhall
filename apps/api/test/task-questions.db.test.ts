import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  askPerson,
  calls,
  cards,
  decide,
  delegate,
  jay,
  MONTH,
  onlyCard,
  owner,
  team,
  untilSaid,
} from "./cards.ts";
import {
  holdAnswer,
  holdDeliveries,
  read,
  releaseDeliveries,
  requestsAbout,
  say,
  stored,
  untilDelivered,
  untilRun,
} from "./harness.ts";
import type { Target } from "./harness.ts";

const REPLY = '\nReply ["June"]';
const june = { decision: "answer" as const, answers: ["June"] };
const answer = (questionId: string, answers = ["June"]) =>
  calls({ name: "tasks", input: { action: "answer", questionId, answers } });

const LIST = calls({ name: "tasks", input: { action: "list" } });
const named = { name: "ask_person", input: { questions: [MONTH], person: "Jay" } };

const eventsOf = async (target: Target, kind: string) =>
  (await stored(target.workspaceId)).log.filter(
    (it) => it.conversationId === target.conversationId && it.kind === kind,
  );
const inTask = async (target: Target, index = 0): Promise<Target> => ({
  ...target,
  conversationId: (await read(owner, target)).tasks[index]?.conversationId ?? "",
});
/** Waits until this many reports came and nothing works on them. */
const untilTold = (target: Target, count: number) =>
  vi.waitFor(
    async () => {
      const thread = await read(owner, target);
      expect(thread.events.filter(({ kind }) => kind === "results")).toHaveLength(count);
      expect(thread.run.status).toBe("complete");
      return thread;
    },
    { timeout: 40_000, interval: 100 },
  );
/** Waits until its one task waits for a card. */
const untilAsked = (target: Target) =>
  vi.waitFor(
    async () => {
      const { tasks, requests } = await read(owner, target);
      expect(tasks).toMatchObject([{ state: "waiting", reason: "request" }]);
      return requests[0];
    },
    { timeout: 40_000, interval: 100 },
  );
const reportsIn = ({ events }: Awaited<ReturnType<typeof read>>) =>
  events.filter((it) => it.kind === "results");

const tried = async (target: Target, message: string, words: string) => {
  await say(owner, target, message);
  await untilSaid(target, words);
};

describe.concurrent("a question of a task", () => {
  it("is answered by the agent that handed it over, while people see the card", async () => {
    const { ask, agentId } = await team();
    const mark = "May or June, please";
    const hears = holdAnswer(`1. ${mark}?`);
    const target = await ask(
      calls(delegate(calls(askPerson({ question: `${mark}?`, choices: ["May", "June"] })))) + REPLY,
    );
    await hears.entered;
    const open = await read(jay, target);
    expect(open.requests).toMatchObject([{ state: "open", kind: "question" }]);
    expect(open.tasks).toMatchObject([{ state: "waiting", reason: "request" }]);
    hears.release();

    const { requests, tasks, ...after } = await untilTold(target, 2);
    expect(requests).toMatchObject([
      { state: "answered", answers: ["June"], by: { id: agentId, name: "Research" } },
    ]);
    expect(tasks).toMatchObject([{ state: "complete", open: false }]);
    const [task] = tasks;
    expect(reportsIn({ ...after, requests, tasks })).toMatchObject([
      { done: [], waiting: [{ taskId: task?.id, state: "asks" }] },
      { done: [{ taskId: task?.id, state: "complete" }], waiting: [] },
    ]);
    const asked = await inTask(target);
    await untilSaid(asked, 'Agent "Research", working for Mira answered your questions of call 1');
    await untilSaid(asked, "Answer: June");
  });

  it("wakes the caller once, and stays open when it leaves the answer to people", async () => {
    const { ask, create } = await team();
    const other = await create("Finance");
    const tasks = [
      { title: "Asks", task: calls(askPerson(MONTH)), agentId: other },
      { title: "Fails", task: "Task Pause here", agentId: other },
    ];
    const target = await ask(calls({ name: "delegate", input: { tasks } }));
    const first = await untilTold(target, 1);
    const [asks, fails] = first.tasks;
    expect(reportsIn(first)).toMatchObject([
      {
        done: [],
        waiting: [
          { taskId: asks?.id, state: "asks" },
          { taskId: fails?.id, state: "paused" },
        ],
      },
    ]);
    // The other one fails again, which reports to the caller again.
    const failing = await inTask(target, 1);
    await say(owner, failing, "Task Pause here");
    await untilRun(owner, failing, "paused");
    await say(owner, target, "Task to pass the time");
    await untilSaid(target, "The task is done.");
    const later = await read(owner, target);
    expect(reportsIn(later)).toHaveLength(1);
    expect(later.requests).toMatchObject([{ state: "open" }]);

    await decide(jay, target, later.requests[0] ?? { id: "" }, june);
    const last = await untilTold(target, 2);
    expect(last.requests).toMatchObject([{ state: "answered", by: { id: jay.id } }]);
    expect(reportsIn(last)[1]).toMatchObject({
      done: [{ taskId: asks?.id }],
      waiting: [{ taskId: fails?.id, state: "paused" }],
    });
  });

  it("comes together with the results of the others, in one request to the model", async () => {
    const { ask } = await team();
    const mark = "Which quarter";
    const counting = "Task about counting the quarters";
    const held = holdAnswer(counting, "task");
    const tasks = [
      { title: "Asks", task: calls(askPerson({ question: `${mark}?`, choices: [] })) },
      { title: "Counts", task: counting },
    ];
    const target = await ask(calls({ name: "delegate", input: { tasks } }));
    await held.entered;
    await vi.waitFor(
      async () =>
        expect((await read(owner, target)).tasks).toMatchObject([
          { state: "waiting" },
          { state: "working" },
        ]),
      { timeout: 40_000, interval: 100 },
    );
    held.release();
    const thread = await untilTold(target, 1);
    expect(reportsIn(thread)).toMatchObject([
      {
        done: [{ taskId: thread.tasks[1]?.id, state: "complete" }],
        waiting: [{ taskId: thread.tasks[0]?.id, state: "asks" }],
      },
    ]);
    const told = requestsAbout("Counts · complete").filter((it) =>
      JSON.stringify(it).includes(`1. ${mark}?`),
    );
    expect(told).toHaveLength(1);
  });

  it("is answered once, by whoever is first", async () => {
    const { ask } = await team();
    const mark = "Which supplier";
    const hears = holdAnswer(`1. ${mark}?`);
    const target = await ask(
      calls(delegate(calls(askPerson({ question: `${mark}?`, choices: [] })))) +
        REPLY +
        "\nShow tools",
    );
    await hears.entered;
    const [card] = (await read(jay, target)).requests;
    await decide(jay, target, card ?? { id: "" }, { decision: "answer", answers: ["Forma"] });
    hears.release();
    await untilSaid(target, "Your answer was not sent.");
    const { requests } = await untilTold(target, 2);
    expect(requests).toMatchObject([{ answers: ["Forma"], by: { id: jay.id } }]);
    await expect(eventsOf(await inTask(target), "decided")).resolves.toHaveLength(1);
  });

  it("goes to the agent that asked for the work, not to the one above it", async () => {
    const { ask, create } = await team();
    const middle = await create("Middle");
    const target = await ask(
      calls(delegate(calls(delegate(calls(askPerson(MONTH)))) + REPLY, middle)) + REPLY,
    );
    const { requests } = await untilTold(target, 1);
    expect(requests).toMatchObject([{ state: "answered", by: { id: middle, name: "Middle" } }]);
    await expect(eventsOf(await inTask(target), "results")).resolves.toHaveLength(2);
  });

  it("counts as a hand-off, so that two agents cannot go on forever", async () => {
    const { ask, create } = await team();
    const other = await create("Finance");
    const task = `Ask again.\n${calls(askPerson(MONTH))}`;
    const target = await ask(calls(delegate(task, other)) + REPLY);
    const asked = await vi.waitFor(
      async () => {
        const { tasks } = await read(owner, target);
        expect(tasks).toMatchObject([{ state: "waiting", reason: "too_many_hand_offs" }]);
        return inTask(target);
      },
      { timeout: 60_000, interval: 200 },
    );
    const decisions = await eventsOf(asked, "decided");
    // The task itself was the first of eight, and the answer that is one too many waits.
    expect(decisions).toHaveLength(8);
    await expect(eventsOf(target, "results")).resolves.toHaveLength(8);
    await owner.ask(
      endpoints.continueTask,
      { ...target, taskId: (await read(owner, target)).tasks[0]?.id ?? "" },
      null,
    );
    await untilTold(target, 9);
  }, 90_000);
});

describe.concurrent("an agent does not answer", () => {
  it("an approval, and does not hear of one", async () => {
    const { ask, create, setRule } = await team();
    const other = await create("Finance");
    await setRule("ask", "on", other, "start_thread");
    const start = calls({ name: "start_thread", input: { text: "Task about June" } });
    const target = await ask(calls(delegate(start, other)) + "\nShow tools");
    const card = await untilAsked(target);
    const before = await stored(target.workspaceId);
    await tried(target, answer(card?.id ?? "", ["Allowed"]), "Only a person decides about that.");
    expect((await cards(target))[0]).toMatchObject({ state: "open", by: null });
    expect(reportsIn(await read(owner, target))).toEqual([]);
    const { conversations } = await stored(target.workspaceId);
    expect(conversations).toHaveLength(before.conversations.length);
  });

  it("a question for a person by name, and does not hear of it", async () => {
    const { ask } = await team();
    const target = await ask(calls(delegate(calls(named))) + REPLY + "\nShow tools");
    const card = await untilAsked(target);
    await tried(target, answer(card?.id ?? ""), "only people answer it");
    expect((await cards(target))[0]).toMatchObject({ state: "open", asked: "Jay" });
    expect(reportsIn(await read(owner, target))).toEqual([]);
  });

  it("what is not a question of its tasks, or only half of one", async () => {
    const { ask } = await team();
    const own = await ask(calls(askPerson(MONTH)));
    const { id } = await onlyCard(own);
    const target = await ask(
      calls(delegate(calls(askPerson(MONTH, { question: "Which year?", choices: [] })))) +
        "\nShow tools",
    );
    const { requests } = await untilTold(target, 1);
    await tried(target, LIST, `"questionId":"${requests[0]?.id}"`);
    await untilSaid(target, '"choices":["May","June"]');
    await tried(target, answer(id), "None of your tasks asks a question");
    await tried(target, answer(requests[0]?.id ?? ""), "Give one answer for each question");
    expect((await cards(target))[0]).toMatchObject({ state: "open" });
    await expect(onlyCard(own)).resolves.toMatchObject({ state: "open" });
  });

  it("what the agent of an earlier task asks for someone else", async () => {
    const { ask } = await team();
    const target = await ask(calls(delegate("Task about June")) + "\nShow tools");
    await untilTold(target, 1);
    const child = await inTask(target);
    await say(owner, child, calls(askPerson(MONTH)));
    const card = await onlyCard(child);
    await tried(target, answer(card.id), "None of your tasks asks a question");
    await expect(onlyCard(child)).resolves.toMatchObject({ state: "open" });
    await expect(cards(target, 0)).resolves.toEqual([]);
  });
});

/** Begins work, and changes something after a task asked and before its caller hears of it. */
async function changedBefore(begin: () => Promise<Target>, change: () => Promise<void>) {
  await holdDeliveries();
  let target: Target;
  let id: string;
  try {
    target = await begin();
    id = (await untilAsked(target))?.id ?? "";
    await change();
  } finally {
    await releaseDeliveries();
  }
  await untilDelivered(target);
  return { target, id };
}

// These hold every delivery, so nothing else may run beside them.
describe("before a question arrives", () => {
  it("the person it names can leave, and it stays one for people", async () => {
    const { ask, workspaceId } = await team();
    const { target, id } = await changedBefore(
      () => ask(calls(delegate(calls(named))) + REPLY + "\nShow tools"),
      async () => {
        await owner.ask(endpoints.removeMember, { workspaceId, userId: jay.id }, null);
      },
    );
    expect(reportsIn(await read(owner, target))).toEqual([]);
    await tried(target, LIST, '"questions":[]');
    await tried(target, answer(id), "only people answer it");
    expect((await cards(target))[0]).toMatchObject({ id, state: "open" });
  });

  it("the caller can lose the right to see the task, and the card stays for people", async () => {
    const { ask, create, workspaceId, agentId } = await team();
    const roleId = randomUUID();
    await owner.ask(
      endpoints.saveReadRole,
      { workspaceId, roleId },
      { name: "Finance", unrestricted: false, memberIds: [owner.id] },
    );
    const roles = { reads: [roleId], edits: [] };
    const none = { reads: [], edits: [] };
    const finance = await create("Finance", { kind: "public", ...roles });
    const research = { workspaceId, agentId };
    await owner.ask(endpoints.setAgentRoles, research, { ...roles, base: none });
    const { target, id } = await changedBefore(
      () => ask(calls(delegate(calls(askPerson(MONTH)), finance)) + REPLY + "\nShow tools"),
      async () => {
        await owner.ask(endpoints.setAgentRoles, research, { ...none, base: roles });
      },
    );
    expect(reportsIn(await read(owner, target))).toEqual([]);
    await tried(target, LIST, '"questions":[]');
    await tried(target, answer(id), "None of your tasks asks a question");
    expect((await cards(target))[0]).toMatchObject({ id, state: "open" });
  });
});
