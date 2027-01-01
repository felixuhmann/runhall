import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import { afterAll, describe, expect, it, vi } from "vite-plus/test";
import { createRuntime } from "../src/app/create-runtime.ts";
import { readInbox } from "../src/modules/inbox/inbox.service.ts";
import {
  askPerson,
  calls,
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
  askNew,
  helperOf,
  holdAnswer,
  later,
  options,
  outcome,
  problem,
  read,
  say,
  untilRun,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { HOUR, inTime, organize, pass, threadOf } from "./threads.ts";

const inboxOf = (who: Person, { workspaceId }: { workspaceId: string }) =>
  who.ask(api.inbox.list, { workspaceId }, null);
const waitingFor = async (who: Person, at: { workspaceId: string }) =>
  (await inboxOf(who, at)).waiting.map(({ card }) => card.id);
const newsFor = async (who: Person, at: { workspaceId: string }) =>
  (await inboxOf(who, at)).news.map(({ thread, items }) => [
    thread.id,
    ...items.map((item) => (item.kind === "flagged" ? item.line : item.reason)),
  ]);
/** Marks as read what the inbox of this person shows of the thread right now. */
async function see(who: Person, target: Target) {
  const { news } = await inboxOf(who, target);
  const through = news.find(({ thread }) => thread.id === target.conversationId)?.items[0]?.at;
  await who.ask(api.threads.markRead, target, { through: through ?? "" });
}
const flag = (line: string) => ({ name: "flag_result", input: { line } });
/** Whoever assigns themself joins the owners. */
const join = (who: Person, target: Target) =>
  organize(who, target, { action: "assign", userId: who.id });

/** Once the thread of a task waits for a person, its caller has answered already. */
const untilWaiting = (target: Target, reason: string) =>
  vi.waitFor(
    async () => {
      const { run, tasks } = await read(owner, target);
      expect(run.status).toBe("complete");
      expect(tasks).toMatchObject([{ state: "waiting", reason }]);
    },
    { timeout: 15_000, interval: 100 },
  );

const runtime = createRuntime(options);
afterAll(() => Promise.all([runtime.database.close(), runtime.modelFetch.close()]));

/** The inbox of someone who asks for it while a teammate decides, between two of its queries. */
function inboxDuring(who: Person, { workspaceId }: Target, decided: () => Promise<void>) {
  const inWorkspace: typeof runtime.database.inWorkspace = (scope, work, settings) =>
    runtime.database.inWorkspace(
      scope,
      (records) => {
        const entries: typeof records.inbox.entries = async (...asked) => {
          const found = await records.inbox.entries(...asked);
          await decided();
          return found;
        };
        return work({ ...records, inbox: { ...records.inbox, entries } });
      },
      settings,
    );
  return readInbox(
    { ...runtime, database: { ...runtime.database, inWorkspace } },
    who,
    workspaceId,
  );
}

describe("what waits", () => {
  it("counts one of two answers at once, tells both whose, and leaves both inboxes", async () => {
    const { ask } = await team();
    const target = await ask(calls(askPerson(MONTH)));
    const card = await onlyCard(target);
    await join(jay, target);
    for (const who of [owner, jay]) {
      await expect(inboxOf(who, target)).resolves.toMatchObject({
        waiting: [{ card, thread: { id: target.conversationId, name: expect.any(String) } }],
        news: [],
      });
    }
    const answers = await Promise.all([
      decide(owner, target, card, { decision: "answer", answers: ["May"] }),
      decide(jay, target, card, { decision: "answer", answers: ["June"] }),
    ]);
    expect(new Set(answers.map(({ by }) => by?.name)).size).toBe(1);
    expect(new Set(answers.map((answer) => answer.answers?.[0])).size).toBe(1);
    for (const who of [owner, jay]) {
      await expect(waitingFor(who, target)).resolves.toEqual([]);
      const { workspaceId } = target;
      const shown = await who.ask(api.requests.readCard, { workspaceId, requestId: card.id }, null);
      expect(shown.card).toMatchObject({ state: "answered", by: answers[0].by });
    }
  });

  it("is as it was at one moment, also when someone answers meanwhile", async () => {
    const { ask } = await team();
    const target = await ask(calls(askPerson(MONTH)));
    const card = await onlyCard(target);
    const { waiting } = await inboxDuring(owner, target, async () => {
      await decide(jay, target, card, { decision: "answer", answers: ["May"] });
    });
    expect(waiting).toMatchObject([{ card: { id: card.id, state: "open" } }]);
    await expect(waitingFor(owner, target)).resolves.toEqual([]);
  });

  it("goes with a snoozed thread for everyone and is back at the chosen time", async () => {
    const { ask } = await team();
    const target = await ask(calls(askPerson(MONTH)));
    const card = await onlyCard(target);
    await join(jay, target);
    await organize(jay, target, { action: "snooze", until: inTime(HOUR) });
    await expect(waitingFor(owner, target)).resolves.toEqual([]);
    await expect(waitingFor(jay, target)).resolves.toEqual([]);
    await pass(target, HOUR);
    await expect(waitingFor(owner, target)).resolves.toEqual([card.id]);
    await expect(waitingFor(jay, target)).resolves.toEqual([card.id]);
  });

  it("is for the owners of the thread and whoever the agent named, the oldest first", async () => {
    const { ask, workspaceId } = await team();
    const first = await ask(calls(askPerson(MONTH)));
    const oldest = await onlyCard(first);
    const { name, input } = askPerson(MONTH);
    const second = await ask(calls({ name, input: { ...input, person: "Jay" } }));
    const named = await onlyCard(second);
    await expect(waitingFor(owner, first)).resolves.toEqual([oldest.id, named.id]);
    await expect(waitingFor(jay, first)).resolves.toEqual([named.id]);
    await organize(owner, first, { action: "assign", userId: jay.id });
    await expect(waitingFor(owner, first)).resolves.toEqual([named.id]);
    await expect(waitingFor(jay, first)).resolves.toEqual([oldest.id, named.id]);
    const mine = await ask(calls(askPerson(MONTH)), undefined, jay, false);
    const hidden = await onlyCard(mine, jay);
    await expect(waitingFor(owner, first)).resolves.toEqual([named.id]);
    await expect(
      outcome(owner.call(api.requests.readCard, { workspaceId, requestId: hidden.id }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
  });

  it("is for the owners of the thread where the person asked, when a task asks", async () => {
    const { ask, create, workspaceId } = await team();
    const [middle, legal] = [await create("Middle"), await create("Lawyer")];
    const target = await ask(
      calls(delegate(calls(delegate(calls(askPerson(MONTH)), legal)), middle)),
      undefined,
      jay,
    );
    await untilWaiting(target, "request");
    const { waiting } = await inboxOf(jay, target);
    expect(waiting).toMatchObject([
      { card: { agent: { id: legal } }, thread: { id: target.conversationId } },
    ]);
    await expect(waitingFor(owner, target)).resolves.toEqual([]);
    // The answer of the lawyer ends its task, and the card still belongs to where the work began.
    const requestId = waiting[0]?.card.id ?? "";
    await decide(jay, target, { id: requestId }, { decision: "answer", answers: ["May"] });
    await vi.waitFor(
      async () => expect((await read(jay, target)).tasks).toMatchObject([{ state: "complete" }]),
      { timeout: 15_000, interval: 100 },
    );
    const shown = await jay.ask(api.requests.readCard, { workspaceId, requestId }, null);
    expect(shown.thread.id).toBe(target.conversationId);
  });

  it("never shows a thread that its owner cannot open any more", async () => {
    const { ask, create, workspaceId } = await team();
    const roleId = randomUUID();
    await owner.ask(
      api.people.saveReadRole,
      { workspaceId, roleId },
      { name: "Legal", unrestricted: false, memberIds: [] },
    );
    const boss = await create("Boss", { kind: "public", reads: [], edits: [] });
    const { name, input } = askPerson(MONTH);
    const target = await ask(calls(askPerson(MONTH)), boss, jay);
    await onlyCard(target, jay);
    const other = await ask(
      calls(delegate(calls({ name, input: { ...input, person: "Jay" } }))),
      boss,
    );
    await untilWaiting(other, "request");
    await expect(waitingFor(jay, target)).resolves.toHaveLength(2);
    await owner.ask(
      api.agents.setRoles,
      { workspaceId, agentId: boss },
      { reads: [roleId], edits: [], base: { reads: [], edits: [] } },
    );
    await expect(waitingFor(jay, target)).resolves.toEqual([]);
    await expect(waitingFor(owner, target)).resolves.toHaveLength(2);
  });

  it("names the thread of the task to whoever the agent named and cannot open the one above", async () => {
    const { ask, create, workspaceId } = await team();
    const roleId = randomUUID();
    await owner.ask(
      api.people.saveReadRole,
      { workspaceId, roleId },
      { name: "Legal", unrestricted: false, memberIds: [] },
    );
    const boss = await create("Boss", { kind: "public", reads: [roleId], edits: [] });
    // The threads of an agent that nobody opened belong to whoever made it.
    const agentId = await create("Desk", undefined, jay);
    const { name, input } = askPerson(MONTH);
    const target = await ask(
      calls(delegate(calls({ name, input: { ...input, person: "Jay" } }), agentId)),
      boss,
    );
    await untilWaiting(target, "request");
    const [mine] = (await inboxOf(owner, target)).waiting;
    const named = (await inboxOf(jay, target)).waiting;
    expect(mine).toMatchObject({
      thread: { id: target.conversationId, agentId: boss },
      isOrigin: true,
    });
    expect(named).toMatchObject([
      {
        card: { id: mine?.card.id },
        thread: { id: mine?.card.conversationId, agentId },
        isOrigin: false,
      },
    ]);
    // Later is that of the thread where the work began, also for someone who cannot open it.
    await organize(owner, target, { action: "snooze", until: inTime(HOUR) });
    await expect(waitingFor(owner, target)).resolves.toEqual([]);
    await expect(waitingFor(jay, target)).resolves.toEqual([]);
    await pass(target, HOUR);
    await expect(waitingFor(jay, target)).resolves.toEqual([mine?.card.id]);

    const other = await ask(calls(delegate(calls(askPerson(MONTH)), agentId)), boss);
    await untilWaiting(other, "request");
    await expect(waitingFor(owner, target)).resolves.toHaveLength(2);
    await expect(waitingFor(jay, target)).resolves.toEqual([mine?.card.id]);
  });
});

describe("news", () => {
  it("has the last line that each answer flagged, until each owner opened the thread", async () => {
    const { ask, agentId } = await team();
    const target = await ask(calls(flag("Half of it"), flag("The report is ready")));
    const thread = await untilRun(owner, target, "complete");
    // Nobody sees the call in the chat.
    expect(thread.events.filter((it) => it.kind === "result" && it.change)).toEqual([]);
    await expect(inboxOf(owner, target)).resolves.toMatchObject({
      waiting: [],
      news: [
        {
          thread: { id: target.conversationId, agentId },
          items: [{ kind: "flagged", agent: { name: "Research" }, line: "The report is ready" }],
        },
      ],
    });
    await expect(newsFor(jay, target)).resolves.toEqual([]);
    await join(jay, target);
    await see(owner, target);
    await expect(newsFor(owner, target)).resolves.toEqual([]);
    await expect(newsFor(jay, target)).resolves.toEqual([
      [target.conversationId, "The report is ready"],
    ]);
    await say(jay, target, calls(flag("One more")));
    await untilRun(owner, target, "complete");
    await expect(newsFor(owner, target)).resolves.toEqual([[target.conversationId, "One more"]]);
    await expect(newsFor(jay, target)).resolves.toEqual([
      [target.conversationId, "One more", "The report is ready"],
    ]);
  });

  it("stays when it came after what someone saw", async () => {
    const { ask } = await team();
    const target = await ask(calls(flag("First")));
    await untilRun(owner, target, "complete");
    const [first] = (await inboxOf(owner, target)).news;
    const through = first?.items[0]?.at ?? "";
    await say(jay, target, calls(flag("Second")));
    await untilRun(owner, target, "complete");
    await owner.ask(api.threads.markRead, target, { through });
    await expect(newsFor(owner, target)).resolves.toEqual([[target.conversationId, "Second"]]);
    await see(owner, target);
    // A window that saw less comes too late.
    await owner.ask(api.threads.markRead, target, { through });
    await expect(newsFor(owner, target)).resolves.toEqual([]);
  });

  it("is done for everyone once a person settled it, also after new words, but not after Undo", async () => {
    const { ask } = await team();
    const target = await ask(calls(flag("First")));
    await untilRun(owner, target, "complete");
    await join(jay, target);
    await organize(owner, target, { action: "settle" });
    await expect(newsFor(jay, target)).resolves.toEqual([]);
    await organize(owner, target, { action: "undo", snoozedUntil: null });
    await expect(newsFor(jay, target)).resolves.toEqual([[target.conversationId, "First"]]);
    await organize(owner, target, { action: "settle" });
    await say(owner, target, calls(flag("Second")));
    await untilRun(owner, target, "complete");
    await expect(newsFor(jay, target)).resolves.toEqual([[target.conversationId, "Second"]]);

    const until = inTime(HOUR);
    await organize(owner, target, { action: "snooze", until });
    await organize(owner, target, { action: "settle" });
    await organize(owner, target, { action: "undo", snoozedUntil: until });
    await pass(target, HOUR);
    await expect(newsFor(jay, target)).resolves.toEqual([[target.conversationId, "Second"]]);
    await organize(owner, target, { action: "settle" });
    await organize(owner, target, { action: "snooze", until: inTime(HOUR) });
    await pass(target, HOUR);
    await expect(newsFor(jay, target)).resolves.toEqual([]);
  });

  it("stays done when work below brings the settled thread back", async () => {
    const { ask } = await team();
    const target = await ask(calls(flag("First"), delegate("Pause here")));
    await untilWaiting(target, "model_failed");
    await organize(owner, target, { action: "settle" });
    await expect(newsFor(owner, target)).resolves.toEqual([]);
    const [task] = (await read(owner, target)).tasks;
    await say(owner, { ...target, conversationId: task?.conversationId ?? "" }, "Go on");
    await expect(threadOf(owner, target)).resolves.toMatchObject({ place: { kind: "active" } });
    expect((await newsFor(owner, target)).flat()).not.toContain("First");
  });

  it("goes with a snoozed thread, and with one that a person settled but not its agent", async () => {
    const { ask } = await team();
    const target = await ask(calls(flag("Ready")));
    await untilRun(owner, target, "complete");
    await organize(owner, target, { action: "snooze", until: inTime(HOUR) });
    await expect(newsFor(owner, target)).resolves.toEqual([]);
    await pass(target, HOUR);
    await expect(newsFor(owner, target)).resolves.toHaveLength(1);
    await organize(owner, target, { action: "settle" });
    await expect(newsFor(owner, target)).resolves.toEqual([]);

    const settle = { name: "organize_thread", input: { action: "settle" } };
    const own = await ask(calls(flag("Done by itself"), settle));
    await untilRun(owner, own, "complete");
    await expect(threadOf(owner, own)).resolves.toMatchObject({ place: { kind: "settled" } });
    await expect(newsFor(owner, own)).resolves.toEqual([[own.conversationId, "Done by itself"]]);
  });

  it("flags nothing for a task, whose answer goes back to the agent that asked", async () => {
    const { ask } = await team();
    const target = await ask(calls(delegate("Task Show tools. " + calls(flag("Ready")))));
    const done = await vi.waitFor(
      async () => {
        const thread = await read(owner, target);
        expect(thread.tasks).toMatchObject([{ state: "complete", open: false }]);
        return thread;
      },
      { timeout: 15_000, interval: 100 },
    );
    await expect(newsFor(owner, target)).resolves.toEqual([]);
    const inside = { ...target, conversationId: done.tasks[0]?.conversationId ?? "" };
    expect(JSON.stringify((await read(owner, inside)).events)).toContain("Nothing was flagged");
    // Once someone goes on there, it is a thread like any other.
    await say(jay, inside, calls(flag("Ready now")));
    await untilRun(owner, inside, "complete");
    await join(jay, inside);
    await expect(newsFor(jay, inside)).resolves.toEqual([[inside.conversationId, "Ready now"]]);
  });

  it("has a paused run with its reason until it goes on", async () => {
    const { workspaceId } = await team();
    const target = await askNew(owner, workspaceId, "Task Pause here");
    await untilRun(owner, target, "paused");
    const agentId = await helperOf(owner, workspaceId);
    const { news } = await inboxOf(owner, target);
    expect(news).toMatchObject([
      { thread: { agentId }, items: [{ kind: "paused", agent: { id: agentId } }] },
    ]);
    await expect(newsFor(owner, target)).resolves.toEqual([
      [target.conversationId, "model_failed"],
    ]);
    await expect(newsFor(jay, target)).resolves.toEqual([]);
    await see(owner, target);
    await expect(newsFor(owner, target)).resolves.toEqual([]);
    // Someone who saw it and snoozed it wants to hear of it again.
    await organize(owner, target, { action: "snooze", until: inTime(HOUR) });
    await expect(newsFor(owner, target)).resolves.toEqual([]);
    await pass(target, HOUR);
    await expect(newsFor(owner, target)).resolves.toHaveLength(1);
    await say(owner, target, "Continue.");
    await untilSaid(target, "Continued.");
    await expect(newsFor(owner, target)).resolves.toEqual([]);
  });

  it("has a paused run also when the clock of its worker is behind", async () => {
    const { workspaceId } = await team();
    const target = await askNew(owner, workspaceId, "Task Pause here");
    await untilRun(owner, target, "paused");
    await see(owner, target);
    await later(-60_000, async () => {
      await say(owner, target, "Task Pause here");
      await untilRun(owner, target, "paused");
    });
    await expect(newsFor(owner, target)).resolves.toEqual([
      [target.conversationId, "model_failed"],
    ]);
  });

  it("has a run that begins paused also when the clock of the API is behind", async () => {
    const { ask, agentId } = await team();
    const target = await ask(calls(flag("Ready")));
    await untilRun(owner, target, "complete");
    await see(owner, target);
    const scope = { workspaceId: target.workspaceId, userId: owner.id };
    await later(-60_000, () =>
      runtime.database.inWorkspace(scope, async ({ agents, runs }) => {
        const [agent] = await agents.usable(agentId);
        await runs.start(
          { userId: owner.id, version: agent!.number },
          { conversationId: target.conversationId, runId: randomUUID() },
          { kind: "results", content: { done: [], waiting: [] } },
          { requestId: randomUUID(), handOffs: 9, reason: "too_many_hand_offs" },
        );
      }),
    );
    await expect(newsFor(owner, target)).resolves.toEqual([
      [target.conversationId, "too_many_hand_offs"],
    ]);
  });

  it("has each paused run below a thread once, where the person asked, with the agent that is stuck", async () => {
    const { ask, create } = await team();
    const [middle, legal, tax] = await Promise.all(
      ["Middle", "Lawyer", "Tax"].map((it) => create(it)),
    );
    const both = {
      name: "delegate",
      input: {
        tasks: [legal, tax].map((agentId) => ({ title: "Check", task: "Pause here", agentId })),
      },
    };
    const target = await ask(calls(delegate(calls(both), middle)));
    await untilWaiting(target, "model_failed");
    const { news } = await inboxOf(owner, target);
    expect(news).toMatchObject([{ thread: { id: target.conversationId } }]);
    const items = news[0]?.items ?? [];
    expect(new Set(items.map(({ agent }) => agent?.id))).toEqual(new Set([legal, tax]));
    expect(items).toMatchObject([
      { kind: "paused", reason: "model_failed" },
      { kind: "paused", reason: "model_failed" },
    ]);
  });

  it("stays read when a task beside a paused one comes back", async () => {
    const { ask } = await team();
    const words = randomUUID();
    const held = holdAnswer(words, "task");
    const tasks = ["Pause here", words].map((task) => ({ title: "Check", task }));
    const target = await ask(calls({ name: "delegate", input: { tasks } }));
    await vi.waitFor(
      async () =>
        expect(await newsFor(owner, target)).toEqual([[target.conversationId, "model_failed"]]),
      { timeout: 15_000, interval: 100 },
    );
    await see(owner, target);
    await expect(newsFor(owner, target)).resolves.toEqual([]);
    held.release();
    await untilSaid(target, "I used the reports");
    await expect(newsFor(owner, target)).resolves.toEqual([]);
  });

  it("is only read by someone who can open the thread", async () => {
    const { ask } = await team();
    const target = await ask(calls(flag("Ready")), undefined, owner, false);
    await untilRun(owner, target, "complete");
    await expect(
      outcome(jay.call(api.threads.markRead, target, { through: inTime(0) })),
    ).resolves.toEqual(problem(404, "not_found"));
    await expect(newsFor(owner, target)).resolves.toHaveLength(1);
  });
});
