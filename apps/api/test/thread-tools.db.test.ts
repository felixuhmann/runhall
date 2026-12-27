import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { AskModel, CreateAgentInput } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import {
  addPage,
  found,
  holdAnswer,
  join,
  modelServer,
  person,
  pickModel,
  read,
  requestsAbout,
  say,
  stop,
  stored,
  untilRead,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { inTime, HOUR, organize } from "./threads.ts";

const NO_THREAD = "There is no thread with this ID.";

let owner: Person;
let jay: Person;
beforeAll(async () => {
  [owner, jay] = await Promise.all([person("Mira"), person("Jay")]);
  await work();
  await work();
});

interface Tool {
  name: string;
  input: object;
}
const calls = (...tools: Array<Tool>) => "Calls: " + JSON.stringify(tools);
const find = (input: object): Tool => ({ name: "find_threads", input });
const open = (threadId: string, input: object = {}): Tool => ({
  name: "read_thread",
  input: { threadId, ...input },
});
const write = (threadId: string, text: string, wake: boolean): Tool => ({
  name: "message_thread",
  input: { threadId, text, wake },
});
const start = (text: string, agentId?: string): Tool => ({
  name: "start_thread",
  input: { text, agentId },
});

const foundThreads = z.object({
  threads: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      agent: z.object({ name: z.string() }),
      status: z.string(),
      place: z.string(),
      lastActivity: z.string(),
      handedOverBy: z.string().optional(),
      found: z.object({ position: z.int(), text: z.string() }).optional(),
    }),
  ),
  next: z.unknown().optional(),
});
const openedThread = z.object({
  messages: z.array(z.object({ position: z.int(), by: z.string(), text: z.string() })),
  more: z.string().optional(),
});
const changed = z.object({ thread: z.object({ id: z.string() }), text: z.string() });

async function team() {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, jay);
  const model = await pickModel(owner, workspaceId, "teammate");
  const create = async (
    name: string,
    access: CreateAgentInput["access"] = { kind: "public", reads: [], edits: [] },
    picked: AskModel | null = model,
  ) => {
    const agentId = randomUUID();
    await owner.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      {
        skillIds: [],
        name,
        access,
        face: "📊",
        instructions: "Prepare the report.",
        model: picked,
      },
    );
    return agentId;
  };
  const [research, finance] = [await create("Research"), await create("Finance")];
  const ask = async (
    question: string,
    { agentId = research, shared = true, who = owner }: Partial<Asked> = {},
  ): Promise<Target> => {
    const target = { workspaceId, conversationId: randomUUID() };
    await who.ask(endpoints.ask, target, { files: [], skills: [], question, agentId, shared });
    return target;
  };
  /** A thread that was asked something and is idle again. */
  const earlier = async (question: string, asked: Partial<Asked> = {}) => {
    const target = await ask("Task " + question, { agentId: finance, ...asked });
    await untilRun(asked.who ?? owner, target, "complete");
    return target;
  };
  /** What the tools answer an agent, in order. */
  const use = async (asked: Partial<Asked>, ...tools: Array<Tool>) => {
    const who = asked.who ?? owner;
    const target = await ask(`Show tools. ${calls(...tools)}`, asked);
    const { events } = await untilRun(who, target, "complete");
    const last = events.at(-1);
    return { target, events, results: last?.kind === "step" ? last.text.split("\n") : [] };
  };
  return { workspaceId, research, finance, create, ask, earlier, use };
}
/** A role that only this person has. */
async function roleOf(member: Person, workspaceId: string) {
  const roleId = randomUUID();
  await owner.ask(
    endpoints.saveReadRole,
    { workspaceId, roleId },
    { name: "Legal", unrestricted: false, memberIds: [member.id] },
  );
  return roleId;
}
interface Asked {
  agentId: string;
  shared: boolean;
  who: Person;
}

const parsed = <T extends z.ZodType>(schema: T, result = ""): z.output<T> =>
  schema.parse(JSON.parse(result));
const textOf = (result = "") => parsed(changed, result).text;

const runsOf = async ({ workspaceId, conversationId }: Target) =>
  (await stored(workspaceId)).runs.filter((run) => run.conversationId === conversationId);
const saidBy = async (target: Target, agentId: string) =>
  (await read(owner, target)).events.filter((it) => "by" in it && it.by === agentId);

/** Holds the next request of the thread that says this, until `release`. */
function holdRequest(question: string) {
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  modelServer.holdNext(
    ({ messages }) => JSON.stringify(messages).includes(question),
    () => {
      entered.resolve();
      return released.promise;
    },
  );
  return { entered: entered.promise, release: released.resolve };
}

describe("an earlier thread", () => {
  it("is found by its words, read with positions and given a note that starts nothing", async () => {
    const { research, earlier, use } = await team();
    const target = await earlier("about the Lumo callipers");
    await earlier("about something else");

    const search = await use({}, find({ words: "lumo calliper" }));
    expect(parsed(foundThreads, search.results[0]).threads).toEqual([
      expect.objectContaining({
        id: target.conversationId,
        title: "Task about the Lumo callipers",
        agent: { name: "Finance" },
        status: "idle",
        place: "active",
        found: { position: 1, text: "Task about the Lumo callipers" },
      }),
    ]);
    expect(search.events).toContainEqual(
      expect.objectContaining({
        lookups: [{ kind: "threads", query: "lumo calliper", found: 1, hasMore: false }],
      }),
    );

    const visit = await use(
      {},
      open(target.conversationId),
      write(target.conversationId, "Lumo sent new ones.", false),
    );
    expect(parsed(openedThread, visit.results[0]).messages).toMatchObject([
      { position: 2, by: 'Agent "Finance"', text: "The task is done." },
      { position: 1, by: "Mira", text: "Task about the Lumo callipers" },
    ]);
    expect(textOf(visit.results[1])).toBe("Left as a note. Nothing starts.");
    const thread = {
      id: target.conversationId,
      title: "Task about the Lumo callipers",
      agentId: expect.any(String),
    };
    expect(visit.events).toContainEqual({
      position: 3,
      kind: "result",
      change: { kind: "thread", isNew: false, thread },
    });

    const after = await read(owner, target);
    expect(after.events.at(-1)).toMatchObject({
      kind: "note",
      text: "Lumo sent new ones.",
      by: research,
      for: owner.id,
      to: [],
    });
    expect(after.names).toMatchObject({ [research]: "Research", [owner.id]: "Mira" });
    await expect(runsOf(target)).resolves.toMatchObject([{ status: "complete" }]);

    // The agent there learns of it with the next question, and whose words they are.
    await say(owner, target, "Anything new?");
    await untilRun(owner, target, "complete");
    expect(JSON.stringify(requestsAbout("Anything new?")[0]?.body)).toContain(
      String.raw`Agent \"Research\", working for Mira: Lumo sent new ones.`,
    );
  });

  it("starts again with a message when it is idle", async () => {
    const { research, earlier, use } = await team();
    const target = await earlier("about May");
    const { results } = await use({}, write(target.conversationId, "June is ready.", true));
    expect(textOf(results[0])).toBe("Sent. Finance was idle and starts now. Do not send it again.");
    const after = await untilRun(owner, target, "complete");
    await expect(saidBy(target, research)).resolves.toMatchObject([
      { kind: "question", text: "June is ready.", for: owner.id },
    ]);
    expect(after.events.at(-1)).toMatchObject({ kind: "step", text: "I read your message." });
    const [first, second, ...more] = await runsOf(target);
    expect(more).toEqual([]);
    expect([first?.handOffs, second?.handOffs]).toEqual([0, 1]);
    expect(second?.forId).toBe(owner.id);
  });

  it("reads a message in its next step while it works", async () => {
    const { research, finance, ask, use } = await team();
    const marker = `Task about ${randomUUID()}`;
    const held = holdRequest(marker);
    const target = await ask(marker, { agentId: finance });
    try {
      await held.entered;
      const { results } = await use({}, write(target.conversationId, "Please add June.", true));
      expect(textOf(results[0])).toBe(
        "Sent. Finance is working and reads this next. Do not send it again.",
      );
    } finally {
      held.release();
    }
    const after = await untilRun(owner, target, "complete");
    expect(after.earlier).toEqual([]);
    expect(after.events.map(({ kind }) => kind)).toEqual(["question", "message", "step", "step"]);
    await expect(saidBy(target, research)).resolves.toHaveLength(1);
  });

  it("keeps a message for Continue while it is paused", async () => {
    const { research, finance, ask, use } = await team();
    const target = await ask("Task Pause here", { agentId: finance });
    await untilRun(owner, target, "paused");
    const { results } = await use({}, write(target.conversationId, "Please add June.", true));
    expect(textOf(results[0])).toBe(
      "Sent. The thread is paused, and Finance reads this when a person continues it. Do not send it again.",
    );
    expect((await read(owner, target)).run).toMatchObject({
      status: "paused",
      reason: "model_failed",
    });
    await say(owner, target, null);
    await untilRun(owner, target, "complete");
    await expect(runsOf(target)).resolves.toHaveLength(1);
    await expect(saidBy(target, research)).resolves.toMatchObject([{ kind: "message" }]);
  });

  it("opens in parts when a message is long", async () => {
    const { workspaceId, create, ask, use } = await team();
    const model = await pickModel(owner, workspaceId, "writes-at-length");
    const agentId = await create("Writer", undefined, model);
    const target = await ask("Write.", { agentId });
    const { events } = await untilRun(owner, target, "complete");
    const answer = events.at(-1);
    const whole = answer?.kind === "step" ? answer.text : "";
    expect(whole).toHaveLength(480_028);
    for (const from of [undefined, 20_000, 480_000]) {
      const { results } = await use({}, open(target.conversationId, { before: 3, from }));
      const { messages, more } = parsed(openedThread, results[0]);
      const end = (from ?? 0) + 20_000;
      expect(messages[0]).toMatchObject({ position: 2, text: whole.slice(from ?? 0, end) });
      // What is left of the last part leaves room for the question above it.
      expect(messages).toHaveLength(end < whole.length ? 1 : 2);
      expect(more).toBe(
        end < whole.length
          ? `The message at 2 has 480028 characters. Read on with before: 3 and from: ${end}.`
          : undefined,
      );
    }
  });

  it("stands on the next page of a long list, and is left out by agent and by status", async () => {
    const { workspaceId, research, finance, earlier, use, ask } = await team();
    const all = await Promise.all(
      Array.from({ length: 21 }, (_, index) => earlier(`Wait 0 number ${index}`)),
    );
    const waiting = await ask("Task Pause here", { agentId: finance });
    await untilRun(owner, waiting, "paused");

    const first = await use({}, find({ agentId: finance, status: "idle" }));
    const page = parsed(foundThreads, first.results[0]);
    expect(page.threads).toHaveLength(20);
    expect((await read(owner, first.target)).events[1]).toMatchObject({
      lookups: [{ kind: "threads", found: 20, hasMore: true }],
    });
    const second = await use({}, find({ agentId: finance, status: "idle", before: page.next }));
    const rest = parsed(foundThreads, second.results[0]);
    expect(rest.next).toBeUndefined();
    const listed = [...page.threads, ...rest.threads];
    expect(listed.map(({ id }) => id).toSorted()).toEqual(
      all.map(({ conversationId }) => conversationId).toSorted(),
    );
    const times = listed.map(({ lastActivity }) => lastActivity);
    expect(times).toEqual(times.toSorted().toReversed());

    const paused = await use({}, find({ status: "waiting" }));
    expect(parsed(foundThreads, paused.results[0]).threads).toMatchObject([
      { id: waiting.conversationId },
    ]);
    // Its own thread would match its own question.
    const own = await use({}, find({ agentId: research, words: "Show tools" }));
    expect(parsed(foundThreads, own.results[0]).threads.map(({ id }) => id)).not.toContain(
      own.target.conversationId,
    );
    expect((await stored(workspaceId)).tasks).toEqual([]);
  });
});

it("says the same about every thread an agent may not open", async () => {
  const { workspaceId, research, finance, create, earlier, use } = await team();
  const roleId = await roleOf(owner, workspaceId);
  const legal = await create("Legal", { kind: "public", reads: [roleId], edits: [] });
  const closed = [
    await earlier("zebra of a role it lacks", { agentId: legal }),
    await earlier("zebra of someone else", { who: jay, shared: false }),
    await earlier("zebra of the same person", { shared: false }),
    await earlier("zebra of the same agent", { shared: false, agentId: research }),
  ].map(({ conversationId }) => conversationId);
  const visible = await earlier("zebra for everyone");
  const before = await stored(workspaceId);

  const mine = await create("Mine", { kind: "private" });
  for (const asked of [{ shared: true }, { shared: false }, { shared: false, agentId: mine }]) {
    const isPrivate = asked.agentId === mine;
    // A private agent opens what its person opens, which here is the thread with Legal too.
    const [ofRole = "", ...alone] = closed;
    const denied = isPrivate ? alone : closed;
    const ids = [...denied, randomUUID()];
    const { results } = await use(
      asked,
      find({ words: "zebra" }),
      ...ids.map((id) => open(id)),
      ...ids.map((id) => write(id, "Hello", true)),
    );
    // The threads that ask here have the word too.
    const listed = new Set(parsed(foundThreads, results[0]).threads.map(({ id }) => id));
    expect([...closed, visible.conversationId].filter((id) => listed.has(id))).toEqual([
      ...(isPrivate ? [ofRole] : []),
      visible.conversationId,
    ]);
    expect(results.slice(1)).toEqual([...ids, ...ids].map(() => NO_THREAD));
  }
  const { results } = await use({}, start("Hello", legal), start("Hello", randomUUID()));
  expect(results).toEqual(
    Array.from({ length: 2 }, () => "You cannot use that agent. No thread was started."),
  );
  const after = await stored(workspaceId);
  const written = (it: typeof after) =>
    it.log.filter(({ conversationId }) => closed.includes(conversationId));
  expect(written(after)).toEqual(written(before));
  expect(after.conversations.filter(({ agentId }) => agentId === legal)).toHaveLength(1);
  expect(finance).not.toBe(legal);
});

it("loses nothing when two agents write into each other's thread 100 times", async () => {
  const { workspaceId, research, finance, earlier } = await team();
  const [one, two] = [await earlier("one", { agentId: research }), await earlier("two")];
  await Promise.all([
    say(owner, one, `Write 100 times into ${two.conversationId}`),
    say(owner, two, `Write 100 times into ${one.conversationId}`),
  ]);
  await vi.waitFor(
    async () => {
      const { log, runs } = await stored(workspaceId);
      expect(log.filter(({ kind }) => kind === "result")).toHaveLength(200);
      expect(runs.filter(({ status }) => status === "queued" || status === "running")).toEqual([]);
    },
    { timeout: 100_000, interval: 250 },
  );
  // After a deadlock another worker would take the run over and hide it.
  expect((await stored(workspaceId)).runs.filter(({ claim }) => claim > 1)).toEqual([]);
  for (const [target, by] of [
    [one, finance],
    [two, research],
  ] as const) {
    const { events } = await read(owner, target);
    expect(events.map(({ position }) => position)).toEqual(events.map((_, index) => index + 1));
    const words = events.flatMap((it) =>
      "text" in it && "by" in it && it.by === by ? [it.text] : [],
    );
    expect(words).toEqual(Array.from({ length: 100 }, (_, index) => `Word ${index}.`));
  }
}, 120_000);

it("counts hand-offs over messages and new threads, and the pause says who is next", async () => {
  const { workspaceId, finance, earlier, ask } = await team();
  const target = await earlier("about May");
  // Every other hand-off goes into the same thread. The last one is a message to it.
  let text = "Task about June";
  for (let left = 9; left > 0; left -= 1) {
    text = calls(left % 2 === 1 ? write(target.conversationId, text, true) : start(text, finance));
  }
  await ask(text);
  const last = await vi.waitFor(
    async () => {
      const { runs, log } = await stored(workspaceId);
      const paused = runs.filter(({ status }) => status === "paused");
      expect(paused).toMatchObject([{ reason: "too_many_hand_offs", handOffs: 9 }]);
      return { run: paused[0], log };
    },
    { timeout: 20_000, interval: 100 },
  );
  expect(last.run?.conversationId).toBe(target.conversationId);
  expect(JSON.stringify(last.log.filter(({ kind }) => kind === "result"))).toContain(
    "Sent. Finance is next, but agents have handed work on 8 times in a row without a person.",
  );
  await say(owner, target, null);
  await untilRun(owner, target, "complete");
}, 30_000);

it("starts a thread that belongs to the person the agent works for and does not report back", async () => {
  const { workspaceId, research, finance, use } = await team();
  for (const shared of [true, false]) {
    const { target, results, events } = await use(
      { shared, who: jay },
      start("Task about June", finance),
    );
    const { thread, text } = parsed(changed, results[0]);
    expect(text).toBe("Started a thread with Finance. Its answer does not come back here.");
    expect(events).toContainEqual(
      expect.objectContaining({ change: expect.objectContaining({ isNew: true }) }),
    );
    const started = { workspaceId, conversationId: thread.id };
    const after = await untilRun(jay, started, "complete");
    expect(after).toMatchObject({
      shared,
      names: { [research]: "Research", [jay.id]: "Jay" },
      events: [
        { kind: "question", text: "Task about June", by: research, for: jay.id },
        { kind: "step", text: "The task is done." },
      ],
    });
    const listed = async (who: Person) =>
      (
        await who.ask(
          endpoints.conversations,
          { workspaceId },
          { agentId: finance, place: "active", after: null },
        )
      ).conversations.find(({ id }) => id === thread.id);
    await expect(listed(jay)).resolves.toMatchObject({
      starter: "Research",
      owners: [{ userId: jay.id, name: "Jay" }],
    });
    expect((await listed(owner))?.id).toBe(shared ? thread.id : undefined);
    const { status } = await owner.call(endpoints.conversation, started, null);
    expect(status).toBe(shared ? 200 : 404);
    await expect(runsOf(target)).resolves.toHaveLength(1);
    expect((await read(jay, target)).events.some(({ kind }) => kind === "results")).toBe(false);
  }
  expect((await stored(workspaceId)).tasks).toEqual([]);
});

it("lets a thread that an agent started go on after Stop of its starter", async () => {
  const { workspaceId, finance, ask } = await team();
  // Only the started thread has the word twice in a row, and only its starter a result behind it.
  const goesOn = holdAnswer("quarterquarter");
  const goesOnToo = holdAnswer("quarterquarter", "tool");
  const target = await ask(calls(start("Task about the {quarter x2}", finance)));
  await Promise.all([goesOn.entered, goesOnToo.entered]);
  const [event] = (await stored(workspaceId)).log.filter(({ kind }) => kind === "result");
  const { output } = z.object({ output: changed }).parse(event?.content);
  const started = { workspaceId, conversationId: output.thread.id };
  await untilRun(owner, target, "running");
  await stop(owner, target);
  expect((await read(owner, target)).run.status).toBe("stopped");
  expect((await read(owner, started)).run.status).toBe("running");
  goesOn.release();
  const { events } = await untilRun(owner, started, "complete");
  expect(events.at(-1)).toMatchObject({ kind: "step", text: "The task is done." });
  goesOnToo.release();
});

const threadsWith = async (who: Person, workspaceId: string, query: string) =>
  (await who.ask(endpoints.search, { workspaceId }, { query })).threads;

it("finds threads by whose turn it is and by where they stand, as the lists say", async () => {
  const { workspaceId, finance, earlier, ask, use } = await team();
  const active = await earlier("about May");
  const snoozed = await earlier("about June");
  await organize(owner, snoozed, { action: "snooze", until: inTime(HOUR) });
  const settled = await earlier("about July");
  await organize(jay, settled, { action: "settle" });
  const card = { name: "ask_person", input: { questions: [{ question: "Which?", choices: [] }] } };
  const asking = await ask(calls(card), { agentId: finance });
  await untilRun(owner, asking, "complete");

  const { results } = await use(
    {},
    ...(["active", "snoozed", "settled"] as const).map((place) => find({ place })),
    ...(["waiting", "idle"] as const).map((status) => find({ status })),
    open(settled.conversationId),
  );
  const ids = (index: number) => parsed(foundThreads, results[index]).threads.map(({ id }) => id);
  expect(ids(0)).toEqual([asking.conversationId, active.conversationId]);
  expect(ids(1)).toEqual([snoozed.conversationId]);
  expect(ids(2)).toEqual([settled.conversationId]);
  expect(ids(3)).toEqual([asking.conversationId]);
  expect(ids(4)).toHaveLength(3);
  expect(JSON.parse(results[5] ?? "")).toMatchObject({ status: "idle", place: "settled" });
  expect((await stored(workspaceId)).conversations).toHaveLength(5);
});

const idsOf = (...targets: Array<Target>) =>
  targets.map(({ conversationId }) => conversationId).toSorted();

describe("the search", () => {
  it("finds a thread by the title someone gave it, and shows that one", async () => {
    const { workspaceId, earlier, use } = await team();
    const target = await earlier("about the Lumo callipers");
    await organize(jay, target, { action: "rename", title: "Quarterly tools", base: null });
    const { conversationId: id } = target;
    // Every message has the title, so any of them can be the one that is shown.
    await expect(threadsWith(owner, workspaceId, "quarterly tool")).resolves.toEqual([
      expect.objectContaining({
        id,
        title: "Quarterly tools",
        snippet: [{ text: expect.any(String), hit: false }],
      }),
    ]);
    const { results } = await use({}, find({ words: "quarterly" }), find({ words: "callipers" }));
    const [byTitle, byWords] = results.map((it) => parsed(foundThreads, it).threads);
    expect(byTitle?.find((it) => it.id === id)).toMatchObject({ title: "Quarterly tools" });
    expect(byWords?.find((it) => it.id === id)).toMatchObject({
      title: "Quarterly tools",
      found: { position: 1 },
    });
  });

  it("goes on after the best 20 with words", async () => {
    const { earlier, use } = await team();
    const all = await Promise.all(
      Array.from({ length: 21 }, (_, index) => earlier(`about ${index} wombats`)),
    );
    // The order is another one once the worker has read them.
    await untilRead();
    const { results } = await use({}, find({ words: "wombats" }));
    const page = parsed(foundThreads, results[0]);
    expect(page.threads).toHaveLength(20);
    const second = await use({}, find({ words: "wombats", before: page.next }));
    const rest = parsed(foundThreads, second.results[0]);
    const ids = new Set([...page.threads, ...rest.threads].map(({ id }) => id));
    expect(all.filter(({ conversationId }) => !ids.has(conversationId))).toEqual([]);
    expect(rest.next).toBeUndefined();
  });

  it("finds what people answered on a card", async () => {
    const { workspaceId, ask, use } = await team();
    const card = { name: "ask_person", input: { questions: [{ question: "Who?", choices: [] }] } };
    const target = await ask(calls(card));
    const [request] = (await untilRun(owner, target, "complete")).requests;
    await jay.ask(
      endpoints.decide,
      { workspaceId, requestId: request?.id ?? "" },
      { decision: "answer", answers: ["The wombat committee"] },
    );
    await vi.waitFor(async () => expect((await read(owner, target)).earlier).toHaveLength(1));
    await untilRun(owner, target, "complete");
    const matches = await threadsWith(owner, workspaceId, "wombat");
    expect(matches.map(({ id }) => id)).toEqual([target.conversationId]);
    const { results } = await use({}, open(target.conversationId));
    expect(results.join("\n")).toContain(
      String.raw`"by":"Jay","text":"Who?\nThe wombat committee"`,
    );
  });

  it("never finds or shows what an agent noted about a person", async () => {
    const { workspaceId, research, finance, ask, use } = await team();
    const address = { workspaceId, agentId: research };
    await owner.ask(endpoints.saveNote, address, { text: "Quokka", baseRevision: 0 });
    // A refused change gives the agent the whole note back.
    const forget = { name: "remember", input: { edits: [{ old: "None", new: "" }] } };
    const target = await ask(calls(forget));
    await untilRun(owner, target, "complete");
    const kept = async () =>
      (await stored(workspaceId)).log.filter(
        ({ conversationId }) => conversationId === target.conversationId,
      );
    expect(JSON.stringify((await kept()).map(({ content }) => content))).toContain("Quokka");
    for (const isCleared of [false, true]) {
      if (isCleared) {
        await owner.ask(endpoints.saveNote, address, { text: "", baseRevision: 1 });
      }
      expect(JSON.stringify((await kept()).map(({ words }) => words))).not.toContain("Quokka");
      for (const who of [owner, jay]) {
        await expect(threadsWith(who, workspaceId, "quokka")).resolves.toEqual([]);
      }
      for (const agentId of [research, finance]) {
        const { results } = await use({ agentId }, open(target.conversationId));
        expect(results[0]).toContain("I handed over the work.");
        expect(results[0]).not.toContain("Quokka");
      }
    }
  });

  it("finds words of a message and of an answer, not those only a tool gave back", async () => {
    const { workspaceId, ask, earlier } = await team();
    const target = await earlier("about the Lumo callipers");
    const page = await addPage(owner, workspaceId, { title: "Stock", body: "Zwieback" });
    const reading = await ask(calls({ name: "read_page", input: { pageId: page.id } }));
    await untilRun(owner, reading, "complete");
    expect(requestsAbout("Zwieback").length).toBeGreaterThan(0);

    const [match, ...more] = await threadsWith(owner, workspaceId, "callipers");
    expect(more).toEqual([]);
    expect(match).toMatchObject({
      id: target.conversationId,
      title: "Task about the Lumo callipers",
      agent: { name: "Finance", face: "📊" },
      isTask: false,
      snippet: [
        { text: "Task about the Lumo ", hit: false },
        { text: "callipers", hit: true },
      ],
    });
    const [done] = await threadsWith(owner, workspaceId, "task done");
    expect(done?.id).toBe(target.conversationId);
    const [handed] = await threadsWith(owner, workspaceId, "handed over");
    expect(handed?.id).toBe(reading.conversationId);
    await expect(
      owner.ask(endpoints.search, { workspaceId }, { query: '"zwieback"' }),
    ).resolves.toMatchObject({ pages: [{ id: page.id }], threads: [] });
  });

  it("finds a task, and marks it, also once the agent that handed it over is deleted", async () => {
    const { workspaceId, research, finance, ask, use } = await team();
    const target = await ask(
      calls({
        name: "delegate",
        input: { tasks: [{ agentId: finance, title: "Check the axles", task: "Task Wait 0" }] },
      }),
    );
    await vi.waitFor(
      async () =>
        expect((await read(owner, target)).events.at(-1)).toMatchObject({
          kind: "step",
          text: expect.stringContaining("I used the reports"),
        }),
      { timeout: 15_000, interval: 100 },
    );
    const matches = await threadsWith(jay, workspaceId, "axles");
    const task = matches.find(({ isTask }) => isTask);
    expect(task).toMatchObject({ title: "Check the axles", agent: { id: finance } });

    await owner.ask(endpoints.deleteAgent, { workspaceId, agentId: research }, null);
    await expect(threadsWith(jay, workspaceId, "axles")).resolves.toEqual([
      { ...task, snippet: expect.any(Array) },
    ]);
    const { results } = await use({ agentId: finance }, find({ words: "axles" }));
    expect(parsed(foundThreads, results[0]).threads).toMatchObject([
      { id: task?.id, title: "Check the axles", handedOverBy: "Research" },
    ]);
  });

  it("finds only what the person may open", async () => {
    const { workspaceId, create, earlier } = await team();
    const roleId = await roleOf(owner, workspaceId);
    const legal = await create("Legal", { kind: "public", reads: [roleId], edits: [] });
    const shared = await earlier("zebra for everyone");
    const mine = await earlier("zebra of Mira", { shared: false });
    const ofRole = await earlier("zebra of a role", { agentId: legal });
    const his = await earlier("zebra of Jay", { shared: false, who: jay });
    const ids = async (who: Person) =>
      (await threadsWith(who, workspaceId, "zebra")).map(({ id }) => id).toSorted();
    await expect(ids(owner)).resolves.toEqual(idsOf(ofRole, mine, shared));
    await expect(ids(jay)).resolves.toEqual(idsOf(his, shared));
    const other = await found(jay);
    await expect(ids(jay)).resolves.toHaveLength(2);
    await expect(threadsWith(jay, other, "zebra")).resolves.toEqual([]);
  });

  it("finds the beginning of an answer that is very long", async () => {
    const workspaceId = await found(owner);
    await pickModel(owner, workspaceId, "writes-at-length");
    const target = { workspaceId, conversationId: randomUUID() };
    await owner.ask(endpoints.ask, target, {
      files: [],
      skills: [],
      agentId: null,
      shared: false,
      question: "Write.",
    });
    const { events } = await untilRun(owner, target, "complete");
    const answer = events.at(-1);
    expect(Buffer.byteLength(answer?.kind === "step" ? answer.text : "")).toBeGreaterThan(
      1_000_000,
    );
    await expect(threadsWith(owner, workspaceId, "foreword")).resolves.toMatchObject([
      { id: target.conversationId, agent: null },
    ]);
    await expect(threadsWith(owner, workspaceId, '"afterword"')).resolves.toEqual([]);
  });
});
