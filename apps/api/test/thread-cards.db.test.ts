import { api, endpoints } from "@company/shared";
import type { ToolRule } from "@company/shared";
import { describe, expect, it, vi } from "vite-plus/test";
import { allow, calls, cards, jay, onlyCard, owner, team as teamWithCards } from "./cards.ts";
import { DAY, read, say, stored, unrestricted, untilBlocked, untilRun } from "./harness.ts";
import type { Target } from "./harness.ts";
import { HOUR, inTime, organize, pass, threadOf } from "./threads.ts";

const write = (threadId: string, text: string, wake: boolean) => ({
  name: "message_thread",
  input: { threadId, text, wake },
});

async function team() {
  const base = await teamWithCards();
  const { workspaceId, ask, create, setRule, agentId } = base;
  const finance = await create("Finance");
  return {
    ...base,
    finance,
    rule: (tool: string, rule: ToolRule = "ask") => setRule(rule, "on", agentId, tool),
    earlier: async (question: string) => {
      const target = await ask(`Task ${question}`, finance);
      await untilRun(owner, target, "complete");
      return target;
    },
    content: (requestId: string) =>
      owner.ask(endpoints.requestContent, { workspaceId, requestId }, null),
  };
}

/** What an agent wrote into a thread. */
const written = async (target: Target) =>
  (await read(owner, target)).events.flatMap((it) =>
    "for" in it && it.for && "text" in it ? [[it.kind, it.text]] : [],
  );

const handled = (target: Target) =>
  vi.waitFor(
    async () => {
      const { requests, events, run } = await read(owner, target);
      expect(requests[0]?.isDone).not.toBeNull();
      expect(run.status).toBe("complete");
      return { request: requests[0], events };
    },
    { timeout: 15_000, interval: 100 },
  );

describe.concurrent("a message on a card", () => {
  it.each([
    [true, "Write to an agent in its thread", "Finance works on it", "question"],
    [false, "Leave a note in a thread", "Nothing", "note"],
  ])("is sent as shown once someone allows it (wake: %s)", async (wake, title, starts, kind) => {
    const { ask, rule, earlier, content } = await team();
    await rule("message_thread");
    const target = await earlier("about May");
    const asking = await ask(calls(write(target.conversationId, "June is\n\nready.", wake)));
    const card = await onlyCard(asking);
    expect(card).toMatchObject({ kind: "approval", title, tool: "Write into threads" });
    await expect(content(card.id)).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "Thread", value: "Task about May" },
        { name: "What it starts", value: starts },
        { name: "Message", value: "June is\n\nready." },
      ],
    });
    await expect(written(target)).resolves.toEqual([]);

    // Neither changes what the card says.
    await organize(jay, target, { action: "settle" });
    await allow(jay, asking, card);
    const { request, events } = await handled(asking);
    expect(request).toMatchObject({
      isDone: true,
      result: expect.stringMatching(/^(?:Sent|Left)/u),
    });
    expect(events).toContainEqual(
      expect.objectContaining({
        kind: "result",
        change: {
          kind: "thread",
          isNew: false,
          thread: expect.objectContaining({ id: target.conversationId, title: "Task about May" }),
        },
      }),
    );
    await untilRun(owner, target, "complete");
    await expect(written(target)).resolves.toEqual([[kind, "June is\n\nready."]]);
    expect((await threadOf(owner, target)).place.kind).toBe("settled");
  });

  it.each(["renamed", "closed"])("is not sent into a thread that was %s since", async (what) => {
    const { workspaceId, finance, ask, rule, earlier } = await team();
    await rule("message_thread");
    const target = await earlier("about May");
    const asking = await ask(calls(write(target.conversationId, "June is ready.", true)));
    const card = await onlyCard(asking);
    if (what === "renamed") {
      await organize(jay, target, { action: "rename", title: "Supplier prices", base: null });
    } else {
      const roleId = crypto.randomUUID();
      await owner.ask(
        api.people.saveReadRole,
        { workspaceId, roleId },
        { name: "Legal", unrestricted: false, memberIds: [owner.id] },
      );
      await owner.ask(
        api.agents.setRoles,
        { workspaceId, agentId: finance },
        { reads: [roleId], edits: [], base: { reads: [], edits: [] } },
      );
    }
    await allow(owner, asking, card);
    const { request } = await handled(asking);
    expect(request).toMatchObject({
      isDone: false,
      result: expect.stringContaining(
        what === "renamed" ? "What the card named has changed since" : "There is no thread",
      ),
    });
    await expect(written(target)).resolves.toEqual([]);
  });

  it("starts a thread with the agent and for the people it names", async () => {
    const { workspaceId, agentId, finance, ask, rule, content } = await team();
    await rule("start_thread");
    for (const shared of [true, false]) {
      const input = { text: "Task about June", agentId: finance };
      const asking = await ask(calls({ name: "start_thread", input }), agentId, owner, shared);
      const card = await onlyCard(asking);
      expect(card.title).toBe("Start a thread");
      await expect(content(card.id)).resolves.toEqual({
        kind: "fields",
        fields: [
          { name: "Agent", value: "Finance" },
          {
            name: "Who can open it",
            value: shared ? "Everyone who can use Finance" : "Only you",
          },
          { name: "Message", value: "Task about June" },
        ],
      });
      const before = (await stored(workspaceId)).conversations.length;
      await allow(owner, asking, card);
      const { request } = await handled(asking);
      expect(request).toMatchObject({ isDone: true });
      const { conversations } = await stored(workspaceId);
      expect(conversations).toHaveLength(before + 1);
      const started = conversations.find(
        (it) => it.agentId === finance && !!it.privateTo !== shared,
      );
      expect(started).toMatchObject({ startedBy: agentId, privateTo: shared ? null : owner.id });
    }
  });

  it("is refused at once, without a card, for a thread that is not there", async () => {
    const { ask, rule } = await team();
    await rule("message_thread");
    const asking = await ask(calls(write(crypto.randomUUID(), "Hello", true)) + "\nShow tools");
    await cards(asking, 0);
    const answer = (await read(owner, asking)).events.at(-1);
    expect(answer).toMatchObject({ text: expect.stringContaining("There is no thread") });
  });
});

describe.concurrent("words of an agent", () => {
  it.each([true, false])("leave a thread where people put it (wake: %s)", async (wake) => {
    const { ask, earlier } = await team();
    for (const place of ["snoozed", "settled"] as const) {
      const target = await earlier(`about ${place}`);
      await organize(
        owner,
        target,
        place === "snoozed" ? { action: "snooze", until: inTime(HOUR) } : { action: "settle" },
      );
      const { place: before } = await threadOf(owner, target);
      await untilRun(
        owner,
        await ask(calls(write(target.conversationId, "June is ready.", wake))),
        "complete",
      );
      await expect(written(target)).resolves.toHaveLength(1);
      await untilRun(owner, target, "complete");
      const after = await threadOf(owner, target);
      expect(after.place).toEqual(before);
      // A person who writes brings it back.
      await say(owner, target, "Thanks.");
      expect((await threadOf(owner, target)).place.kind).toBe("active");
    }
  });

  it("begin the quiet days again, and are seen before someone settles the thread", async () => {
    const { ask, earlier } = await team();
    const target = await earlier("about May");
    await pass(target, 6 * DAY);
    const seen = await threadOf(owner, target);
    await untilRun(
      owner,
      await ask(calls(write(target.conversationId, "June is ready.", false))),
      "complete",
    );
    const { status } = await owner.call(endpoints.organize, target, {
      action: "settle",
      base: seen.revision,
    });
    expect(status).toBe(409);
    await pass(target, 6 * DAY);
    expect((await threadOf(owner, target)).place.kind).toBe("active");
    await pass(target, DAY);
    expect((await threadOf(owner, target)).place.kind).toBe("settled");
  });

  it("keep nobody from settling the thread, unlike those of a person", async () => {
    const { ask, earlier } = await team();
    const target = await earlier("about May");
    const settle = {
      name: "organize_thread",
      input: { action: "settle", threadId: target.conversationId },
    };
    const note = write(target.conversationId, "June is ready.", false);
    await untilRun(owner, await ask(calls(note, settle)), "complete");
    await expect(written(target)).resolves.toHaveLength(1);
    const { place } = await threadOf(owner, target);
    expect(place).toMatchObject({ kind: "settled", by: "Research" });
  });

  it("bring a thread back when it then waits for a person", async () => {
    const { workspaceId, ask, earlier } = await team();
    const target = await earlier("about May");
    await organize(owner, target, { action: "snooze", until: inTime(HOUR) });
    await unrestricted((tx) =>
      tx.conversation.updateMany({
        where: { workspaceId, id: target.conversationId },
        data: { connectionId: null, model: null },
      }),
    );
    await untilRun(
      owner,
      await ask(calls(write(target.conversationId, "June is ready.", true))),
      "complete",
    );
    await expect(threadOf(owner, target)).resolves.toMatchObject({
      status: "paused",
      place: { kind: "active" },
    });
    await expect(owner.ask(endpoints.inbox, { workspaceId }, null)).resolves.toMatchObject({
      waiting: [],
      news: [
        {
          thread: { id: target.conversationId },
          items: [{ kind: "paused", reason: "model_removed", agent: { name: "Finance" } }],
        },
      ],
    });
  });

  it("allow nothing on a card of that thread", async () => {
    const { workspaceId, finance, ask, setRule } = await team();
    await setRule("ask", "on", finance, "start_thread");
    const target = await ask(
      calls({ name: "start_thread", input: { text: "Task about June" } }),
      finance,
    );
    const card = await onlyCard(target);
    const { conversationId } = target;
    const both = calls(
      write(conversationId, "Allowed", false),
      write(conversationId, "Allowed", true),
    );
    await untilRun(owner, await ask(both), "complete");
    await untilRun(owner, target, "complete");
    await expect(written(target)).resolves.toHaveLength(2);
    await expect(onlyCard(target)).resolves.toEqual(card);
    expect(card.state).toBe("open");
    const { conversations, log } = await stored(workspaceId);
    expect(conversations).toHaveLength(2);
    expect(log.filter(({ kind }) => kind === "decided" || kind === "made")).toEqual([]);
  });

  it("are not in the inbox by themselves", async () => {
    const { workspaceId, ask, earlier } = await team();
    const target = await earlier("about May");
    const { conversationId } = target;
    const both = calls(
      write(conversationId, "A note.", false),
      write(conversationId, "June.", true),
    );
    await untilRun(owner, await ask(both), "complete");
    await untilRun(owner, target, "complete");
    await expect(written(target)).resolves.toHaveLength(2);
    await expect(owner.ask(endpoints.inbox, { workspaceId }, null)).resolves.toEqual({
      waiting: [],
      news: [],
      routines: [],
      issues: [],
      sales: [],
    });
  });
});

it("lets an agent write into its paused task while a person continues that task", async () => {
  const { workspaceId, finance, ask } = await team();
  const pausing = Array.from({ length: 4 }, (_, index) => ({
    title: `Part ${index}`,
    task: "Task Pause here",
    agentId: finance,
  }));
  const nested = calls({ name: "delegate", input: { tasks: pausing } });
  // The IDs are random. Only a task with a smaller one than its caller would lock in another order.
  const untilSmaller = async () => {
    for (;;) {
      const top = await ask(
        calls({ name: "delegate", input: { tasks: [{ title: "Middle", task: nested }] } }),
      );
      const middle = await vi.waitFor(
        async () => {
          const [row] = (await read(owner, top)).tasks;
          expect(row).toMatchObject({ state: "waiting", reason: "model_failed" });
          const conversationId = row?.conversationId ?? "";
          const { tasks } = await read(owner, { workspaceId, conversationId });
          expect(tasks.map(({ state }) => state)).toEqual(pausing.map(() => "waiting"));
          return { conversationId, taskId: row?.id ?? "", below: tasks };
        },
        { timeout: 20_000, interval: 100 },
      );
      const leaf = middle.below.find(({ conversationId: id }) => id && id < middle.conversationId);
      if (leaf?.conversationId) {
        return { top, middle, leaf: leaf.conversationId };
      }
    }
  };
  const { top, middle, leaf } = await untilSmaller();
  const between = { workspaceId, conversationId: middle.conversationId };
  const [continuing] = await unrestricted(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "run" WHERE "conversation_id" = ${leaf}::uuid FOR UPDATE`;
    await say(owner, between, calls(write(leaf, "Look at May.", true)));
    await untilBlocked(tx);
    const pressed = owner.call(endpoints.continueTask, { ...top, taskId: middle.taskId }, null);
    await untilBlocked(tx, 2);
    return [pressed];
  });
  expect((await continuing)?.status).toBe(200);
  await untilRun(owner, { workspaceId, conversationId: leaf }, "complete");
  // The results of the tasks start more runs.
  const { runs, log } = await vi.waitFor(
    async () => {
      const all = await stored(workspaceId);
      expect(all.runs.filter(({ status }) => /queued|running/u.test(status))).toEqual([]);
      return all;
    },
    { timeout: 20_000, interval: 100 },
  );
  // After a deadlock another worker would take the run over and hide it.
  const own = runs.filter(({ conversationId }) => conversationId === middle.conversationId);
  expect(own.map(({ claim }) => claim)).toEqual(own.map(() => 1));
  expect(log.filter(({ kind }) => kind === "continued")).toHaveLength(pausing.length);
}, 60_000);
