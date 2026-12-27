import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { describe, expect, it, vi } from "vite-plus/test";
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
import { askNew, outcome, problem, read, say, untilRun } from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { HOUR, inTime, organize, pass, threadOf } from "./threads.ts";

const inboxOf = (who: Person, { workspaceId }: { workspaceId: string }) =>
  who.ask(endpoints.inbox, { workspaceId }, null);
const waitingFor = async (who: Person, at: { workspaceId: string }) =>
  (await inboxOf(who, at)).waiting.map(({ card }) => card.id);
const newsFor = async (who: Person, at: { workspaceId: string }) =>
  (await inboxOf(who, at)).news.map(({ thread, items }) => [
    thread.id,
    ...items.map((item) => (item.kind === "flagged" ? item.line : item.reason)),
  ]);
const open = (who: Person, target: Target) => who.ask(endpoints.readThread, target, null);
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
      const shown = await who.ask(endpoints.request, { workspaceId, requestId: card.id }, null);
      expect(shown.card).toMatchObject({ state: "answered", by: answers[0].by });
    }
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
      outcome(owner.call(endpoints.request, { workspaceId, requestId: hidden.id }, null)),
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
    const shown = await jay.ask(endpoints.request, { workspaceId, requestId }, null);
    expect(shown.thread.id).toBe(target.conversationId);
  });

  it("never shows a thread that its owner cannot open any more", async () => {
    const { ask, create, workspaceId } = await team();
    const roleId = randomUUID();
    await owner.ask(
      endpoints.saveReadRole,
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
      endpoints.setAgentRoles,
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
      endpoints.saveReadRole,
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
    expect(mine?.thread).toMatchObject({ id: target.conversationId, agentId: boss });
    expect(named).toMatchObject([
      { card: { id: mine?.card.id }, thread: { id: mine?.card.conversationId, agentId } },
    ]);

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
    await open(owner, target);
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

  it("has a paused run with its reason, also of Ask, until it goes on", async () => {
    const { workspaceId } = await team();
    const target = await askNew(owner, workspaceId, "Task Pause here");
    await untilRun(owner, target, "paused");
    const { news } = await inboxOf(owner, target);
    expect(news).toMatchObject([
      { thread: { agentId: null }, items: [{ kind: "paused", agent: null }] },
    ]);
    await expect(newsFor(owner, target)).resolves.toEqual([
      [target.conversationId, "model_failed"],
    ]);
    await expect(newsFor(jay, target)).resolves.toEqual([]);
    await open(owner, target);
    await expect(newsFor(owner, target)).resolves.toEqual([]);
    // Someone who saw it and snoozed it wants to hear of it again.
    await organize(owner, target, { action: "snooze", until: inTime(1000) });
    await expect(newsFor(owner, target)).resolves.toEqual([]);
    await vi.waitFor(async () => expect(await newsFor(owner, target)).toHaveLength(1), {
      timeout: 5000,
      interval: 100,
    });
    await say(owner, target, "Continue.");
    await untilSaid(target, "Continued.");
    await expect(newsFor(owner, target)).resolves.toEqual([]);
  });

  it("has a paused task once, where the person asked, and names the agent that is stuck", async () => {
    const { ask, create } = await team();
    const [middle, legal] = [await create("Middle"), await create("Lawyer")];
    const target = await ask(calls(delegate(calls(delegate("Pause here", legal)), middle)));
    await untilWaiting(target, "model_failed");
    const { news } = await inboxOf(owner, target);
    expect(news).toMatchObject([
      {
        thread: { id: target.conversationId },
        items: [{ kind: "paused", agent: { id: legal }, reason: "model_failed" }],
      },
    ]);
    expect(news[0]?.items).toHaveLength(1);
  });

  it("is only read by someone who can open the thread", async () => {
    const { ask } = await team();
    const target = await ask(calls(flag("Ready")), undefined, owner, false);
    await untilRun(owner, target, "complete");
    await expect(outcome(jay.call(endpoints.readThread, target, null))).resolves.toEqual(
      problem(404, "not_found"),
    );
    await expect(newsFor(owner, target)).resolves.toHaveLength(1);
  });
});
