import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  holdAnswer,
  DAY,
  found,
  holdDeliveries,
  join,
  outcome,
  person,
  pickModel,
  problem,
  read,
  releaseDeliveries,
  requestsAbout,
  say,
  stop,
  stored,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { inTime, listOf, organize, organizing, pass, placeOf, threadOf } from "./threads.ts";

let mira: Person;
let jay: Person;
beforeAll(async () => {
  [mira, jay] = await Promise.all([person("Mira Berg"), person("Jay")]);
  await work();
  await work();
});

/** Mira owns the workspace. The agents of a model that does what the question tells it. */
async function team() {
  const workspaceId = await found(mira);
  await join(mira, workspaceId, jay);
  const model = await pickModel(mira, workspaceId, "teammate");
  const create = async (name: string) => {
    const agentId = randomUUID();
    const access = { kind: "public" as const, reads: [], edits: [] };
    const input = { skillIds: [], name, face: "🛟", instructions: "Help.", model, access };
    await mira.ask(endpoints.createAgent, { workspaceId, agentId }, input);
    return agentId;
  };
  return { workspaceId, agentId: await create("Helpdesk"), create };
}
type Team = Awaited<ReturnType<typeof team>>;

interface ToolCall {
  name: string;
  input: object;
}
type Organize = { action: string } & Partial<
  Record<"threadId" | "title" | "until" | "person", string>
>;
const organizeCall = (input: Organize): ToolCall => ({ name: "organize_thread", input });
const handOver = (...tasks: Array<{ title: string; task: string; agentId?: string }>) => ({
  name: "delegate",
  input: { tasks },
});

async function ask(
  who: Person,
  { workspaceId, agentId }: Pick<Team, "workspaceId" | "agentId">,
  calls: Array<ToolCall>,
  { words = "Please.", shared = true } = {},
): Promise<Target> {
  const target = { workspaceId, conversationId: randomUUID() };
  // Without calls, the scripted model answers at once.
  const question =
    calls.length > 0 ? `${words}\nCalls: ${JSON.stringify(calls)}` : `${words} Continue.`;
  await who.ask(endpoints.ask, target, { files: [], skills: [], agentId, shared, question });
  return target;
}

/** What the lines of the thread say that an agent did with threads. */
const told = async (who: Person, target: Target) =>
  (await read(who, target)).events.flatMap((event) =>
    event.kind === "result" && event.change?.kind === "organized" ? [event.change.text] : [],
  );

/** Asks an agent in a new thread and returns what its tool answered. */
async function tell(who: Person, at: Team, ...calls: Array<Organize>) {
  const target = await ask(who, at, calls.map(organizeCall));
  await untilRun(who, target, "complete");
  return told(who, target);
}

const untilTold = (who: Person, target: Target, count = 1) =>
  vi.waitFor(async () => expect(await told(who, target)).toHaveLength(count), {
    timeout: 30_000,
    interval: 100,
  });

/** A thread that has its answer and does nothing. */
async function finished(who: Person, at: Team, words = "Who gets paid?") {
  const target = await ask(who, at, [], { words });
  await untilRun(who, target, "complete");
  return target;
}

const untilTasks = (who: Person, target: Target, state: string) =>
  vi.waitFor(
    async () => {
      const { tasks } = await read(who, target);
      expect(tasks.map((task) => task.state)).toEqual(tasks.map(() => state));
      expect(tasks.length).toBeGreaterThan(0);
      return tasks;
    },
    { timeout: 30_000, interval: 100 },
  );

const untilResults = (who: Person, target: Target) =>
  vi.waitFor(
    async () => {
      const { events, run } = await read(who, target);
      expect(events.some(({ kind }) => kind === "results")).toBe(true);
      expect(run.status).toBe("complete");
    },
    { timeout: 45_000, interval: 100 },
  );

/** What each request about these words told the model about the time. */
const clocks = (words: string) =>
  requestsAbout(words).map(
    ({ body }) =>
      /When you began this reply, it was [^.]+\./u.exec(JSON.stringify(body) ?? "")?.[0],
  );

const refused = (...agents: Array<string>) => [
  409,
  JSON.stringify({ error: "still_working", agents }),
];

const year = new Date().getUTCFullYear() + 1;

describe.concurrent("an agent that is asked to organize a thread", () => {
  it("does it for everyone and says what became of it", async () => {
    const at = await team();
    const target = await finished(mira, at, "Payroll?");
    const threadId = target.conversationId;
    await expect(
      tell(
        jay,
        at,
        { action: "rename", threadId, title: "May" },
        { action: "snooze", threadId, until: `${year}-07-05T09:00` },
      ),
    ).resolves.toEqual([
      "“May”: Renamed to “May”.",
      expect.stringMatching(/^“May”: Snoozed until \w+, July 5, \d+ at 9:00.AM, UTC\.$/u),
    ]);
    await expect(placeOf(mira, at, target)).resolves.toEqual({
      kind: "snoozed",
      until: `${year}-07-05T09:00:00.000Z`,
      by: "Helpdesk",
    });
    await expect(
      tell(
        jay,
        at,
        { action: "wake", threadId },
        { action: "settle", threadId },
        { action: "reopen", threadId },
        { action: "assign", threadId, person: "jay" },
        { action: "assign", threadId, person: "Mira" },
      ),
    ).resolves.toEqual([
      "“May”: Active again.",
      "“May”: Settled.",
      "“May”: Active again.",
      "“May”: Owners now: Jay and Mira Berg.",
      // Jay asked, so his own place goes to Mira.
      "“May”: Owners now: Mira Berg.",
    ]);
    const { events } = await stored(at.workspaceId);
    expect(events.at(-1)).toMatchObject({ kind: "thread.assigned", actorId: at.agentId });
  });

  it("is told why nothing happened", async () => {
    const at = await team();
    const { conversationId: threadId } = await finished(mira, at);
    const wrong = [`${year}-01-04T09:00Z`, `${year}-02-31T09:00`, "tomorrow", undefined];
    await expect(
      tell(
        jay,
        at,
        { action: "snooze", threadId, until: "2026-01-05T09:00" },
        ...wrong.map((until) => ({ action: "snooze", threadId, ...(until && { until }) })),
        { action: "rename", threadId },
        { action: "assign", threadId, person: "Kim" },
        { action: "settle", threadId: randomUUID() },
      ),
    ).resolves.toEqual([
      "Not snoozed: that time has passed.",
      ...wrong.map(
        () =>
          "Not snoozed: write until like 2027-01-04T09:00, as the clocks of the person show it.",
      ),
      "Not renamed: title is missing.",
      "Not assigned: nobody called “Kim” can open this thread. It can go to Jay and Mira Berg.",
      "There is no thread with this ID.",
    ]);
  });

  it("cannot reach the Only me thread of someone from a shared one, or give one away", async () => {
    const at = await team();
    const alone = await ask(mira, at, [organizeCall({ action: "assign", person: "Jay" })], {
      shared: false,
    });
    await untilRun(mira, alone, "complete");
    await expect(told(mira, alone)).resolves.toEqual([
      "Not assigned: only a thread that several people share has owners to choose.",
    ]);
    await expect(
      tell(mira, at, { action: "settle", threadId: alone.conversationId }),
    ).resolves.toEqual(["There is no thread with this ID."]);
    await expect(placeOf(mira, at, alone)).resolves.toEqual({ kind: "active" });
  });

  it("does it in two threads that change each other at the same moment", async () => {
    const at = await team();
    const pairs = await Promise.all(
      Array.from({ length: 4 }, async () => [await finished(mira, at), await finished(jay, at)]),
    );
    for (const [one, other] of pairs) {
      if (!one || !other) {
        throw new Error("There are always two");
      }
      const rename = (who: Person, target: Target, { conversationId: threadId }: Target) =>
        say(
          who,
          target,
          `Go.\nCalls: ${JSON.stringify([organizeCall({ action: "rename", threadId, title: "Mutual" })])}`,
        );
      await Promise.all([rename(mira, one, other), rename(jay, other, one)]);
      await untilRun(mira, one, "complete");
      await untilRun(jay, other, "complete");
      expect((await threadOf(mira, one)).title).toBe("Mutual");
      expect((await threadOf(mira, other)).title).toBe("Mutual");
    }
    // A worker that has to begin again after a deadlock takes the run a second time.
    const { runs } = await stored(at.workspaceId);
    expect(new Set(runs.map(({ claim }) => claim))).toEqual(new Set([1]));
  });
});

describe.concurrent("the clock of a person", () => {
  it("tells the model what time it is for them, and is the same during one reply", async () => {
    const at = await team();
    const traveller = await person("Tara");
    await join(mira, at.workspaceId, traveller);
    await expect(
      outcome(traveller.send("PUT", "/api/me/time-zone", { timeZone: "Mars/Base" })),
    ).resolves.toEqual([400, '{"error":"invalid"}']);
    // The workspace is in UTC, and nobody heard from the browser of Tara yet.
    const unknown = await ask(traveller, at, [], { words: "Clock one?" });
    await untilRun(traveller, unknown, "complete");
    await traveller.ask(endpoints.setTimeZone, {}, { timeZone: "Pacific/Kiritimati" });
    const until = `${year}-01-04T09:00`;
    const target = await ask(traveller, at, [organizeCall({ action: "snooze", until })], {
      words: "Clock two?",
    });
    await untilRun(traveller, target, "complete");
    expect(clocks("Clock one?")[0]).toMatch(
      / in the time zone UTC, which is that of the person whose message began it\.$/u,
    );
    const [first, second] = clocks("Clock two?");
    expect(first).toMatch(
      / in the time zone Pacific\/Kiritimati, which is that of the person whose message began it\.$/u,
    );
    expect(second).toBe(first);
    const weekday = new Intl.DateTimeFormat("en", {
      weekday: "long",
      timeZone: "Pacific/Kiritimati",
    }).format(new Date());
    expect(first).toContain(`it was ${weekday}, `);
    await expect(placeOf(traveller, at, target)).resolves.toMatchObject({
      kind: "snoozed",
      until: `${year}-01-03T19:00:00.000Z`,
    });
  });
});

describe.concurrent("an agent that settles its own thread", () => {
  const settle = [organizeCall({ action: "settle" })];
  const LATER = "It settles when this reply ends. A new message before that cancels it.";

  it("has it settled once its reply ends", async () => {
    const at = await team();
    const words = randomUUID();
    const held = holdAnswer(words, "tool");
    const target = await ask(mira, at, settle, { words });
    await untilTold(mira, target);
    await expect(told(mira, target)).resolves.toEqual([LATER]);
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });
    held.release();
    await untilRun(mira, target, "complete");
    await expect(placeOf(mira, at, target)).resolves.toMatchObject({
      kind: "settled",
      by: "Helpdesk",
    });
  });

  it("does not when someone writes before that", async () => {
    const at = await team();
    const words = randomUUID();
    const held = holdAnswer(words, "tool");
    const target = await ask(mira, at, settle, { words });
    await untilTold(mira, target);
    await say(jay, target, "Wait, one more thing");
    held.release();
    expect((await stored(at.workspaceId)).runs).toHaveLength(1);
    await untilRun(mira, target, "complete");
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });
  });

  it("does not when its reply never ends", async () => {
    const at = await team();
    const words = randomUUID();
    holdAnswer(words, "tool");
    const stopped = await ask(mira, at, settle, { words });
    await untilTold(mira, stopped);
    await expect(placeOf(mira, at, stopped)).resolves.toEqual({ kind: "active" });
    await stop(jay, stopped);
    await expect(placeOf(mira, at, stopped)).resolves.toEqual({ kind: "active" });
    const failed = await ask(mira, at, settle, { words: "Then fail." });
    await untilRun(mira, failed, "paused");
    await expect(told(mira, failed)).resolves.toEqual([LATER]);
    await expect(placeOf(mira, at, failed)).resolves.toEqual({ kind: "active" });
  });

  it("waits for a task it hands over after that, and is refused after one", async () => {
    const at = await team();
    const finance = await at.create("Finance");
    const words = randomUUID();
    const held = [holdAnswer(words, "task"), holdAnswer(words, "task")];
    const task = { title: "Figures", task: words, agentId: finance };
    const before = await ask(mira, at, [...settle, handOver(task)]);
    const after = await ask(mira, at, [handOver(task), ...settle]);
    await untilRun(mira, before, "complete");
    await untilRun(mira, after, "complete");
    await expect(told(mira, before)).resolves.toEqual([LATER]);
    await expect(told(mira, after)).resolves.toEqual([
      "Not settled: Finance is still working on it.",
    ]);
    await expect(placeOf(mira, at, before)).resolves.toEqual({ kind: "active" });
    for (const { release } of held) {
      release();
    }
    await Promise.all([untilResults(mira, before), untilResults(mira, after)]);
    await expect(placeOf(mira, at, before)).resolves.toMatchObject({ kind: "settled" });
    await expect(placeOf(mira, at, after)).resolves.toEqual({ kind: "active" });
  });
});

describe("a thread that handed work over", () => {
  it("cannot be settled before the results are back, and says whose are missing", async () => {
    const at = await team();
    const [finance, legal] = [await at.create("Finance"), await at.create("Legal")];
    await holdDeliveries();
    let target: Target;
    try {
      target = await ask(mira, at, [
        handOver(
          { title: "Figures", task: "Wait 100", agentId: finance },
          { title: "Contract", task: "Pause here", agentId: legal },
        ),
      ]);
      await vi.waitFor(
        async () => {
          const { tasks } = await read(mira, target);
          expect(tasks.map(({ state }) => state)).toEqual(["complete", "waiting"]);
        },
        { timeout: 30_000 },
      );
      // Finance is done, but its result is not here yet. Legal only waits for a person.
      await expect(outcome(organizing(jay, target, { action: "settle" }))).resolves.toEqual(
        refused("Finance"),
      );
      expect((await threadOf(jay, target)).status).toBe("running");
    } finally {
      await releaseDeliveries();
    }
    await untilResults(mira, target);
    // The row says that somebody is needed.
    expect((await threadOf(jay, target)).status).toBe("paused");
    await organize(jay, target, { action: "settle" });
    await expect(placeOf(mira, at, target)).resolves.toMatchObject({ kind: "settled", by: "Jay" });

    // Stopping what still waits is no reason to take that back.
    await stop(jay, target);
    await expect(placeOf(mira, at, target)).resolves.toMatchObject({ kind: "settled", by: "Jay" });
  });

  it("stays active while a task works, however long, and is quiet from its end", async () => {
    const at = await team();
    const words = randomUUID();
    const held = holdAnswer(words, "task");
    const target = await ask(mira, at, [handOver({ title: "Figures", task: words })]);
    await untilRun(mira, target, "complete");
    await pass(target, 8 * DAY);
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });
    held.release();
    await untilResults(mira, target);
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });
    await pass(target, 7 * DAY);
    await expect(placeOf(mira, at, target)).resolves.toMatchObject({ kind: "settled", by: null });
  });

  it("stays snoozed when results arrive, and wakes when a task below waits for a person", async () => {
    const at = await team();
    const snoozed = async (words: string, script = "") => {
      const held = holdAnswer(words, "task");
      const task = words + script;
      const target = await ask(mira, at, [handOver({ title: "Part", task })]);
      await untilRun(mira, target, "complete");
      await organize(jay, target, { action: "snooze", until: inTime(DAY) });
      held.release();
      return target;
    };
    const nested = JSON.stringify([handOver({ title: "Deep", task: "Pause here" })]);
    const [done, waiting] = await Promise.all([
      snoozed(randomUUID()),
      snoozed(randomUUID(), `\nCalls: ${nested}`),
    ]);
    await untilResults(mira, done);
    await expect(placeOf(mira, at, done)).resolves.toMatchObject({ kind: "snoozed" });
    const [task] = await untilTasks(mira, waiting, "waiting");
    await expect(placeOf(mira, at, waiting)).resolves.toEqual({ kind: "active" });
    expect((await threadOf(mira, waiting)).status).toBe("paused");

    // Whoever continues it from here works in this thread again.
    await organize(jay, waiting, { action: "settle" });
    const place = { ...waiting, taskId: task?.id ?? "" };
    await jay.ask(endpoints.continueTask, place, null);
    await expect(placeOf(mira, at, waiting)).resolves.toEqual({ kind: "active" });
    await untilResults(mira, waiting);
  });

  it("wakes once when a task further down waits, while the one beside it still works", async () => {
    const at = await team();
    const words = randomUUID();
    const nested = JSON.stringify([
      handOver({ title: "Stuck", task: "Pause here" }, { title: "Long", task: words }),
    ]);
    const part = holdAnswer(words, "task");
    const task = `${words}\nCalls: ${nested}`;
    const target = await ask(mira, at, [handOver({ title: "Part", task })]);
    await untilRun(mira, target, "complete");
    await organize(jay, target, { action: "snooze", until: inTime(DAY) });
    await part.entered;
    const long = holdAnswer(words, "task");
    part.release();
    await vi.waitFor(
      async () => expect((await threadOf(mira, target)).place).toEqual({ kind: "active" }),
      { timeout: 30_000, interval: 100 },
    );
    await expect(read(mira, target)).resolves.toMatchObject({ tasks: [{ state: "working" }] });
    expect((await threadOf(mira, target)).status).toBe("running");

    // The end of the other one is nothing new for whoever put it off since.
    const snoozed = await organize(jay, target, { action: "snooze", until: inTime(DAY) });
    long.release();
    await untilTasks(mira, target, "waiting");
    await expect(threadOf(jay, target)).resolves.toMatchObject({
      place: snoozed.place,
      revision: snoozed.revision,
      status: "paused",
    });
  });

  it("wakes when a task it hands over cannot even begin", async () => {
    const at = await team();
    const { workspaceId } = at;
    const { connectionId, model } = await pickModel(mira, workspaceId, "steps-0");
    const finance = randomUUID();
    const access = { kind: "public" as const, reads: [], edits: [] };
    await mira.ask(
      endpoints.createAgent,
      { workspaceId, agentId: finance },
      {
        skillIds: [],
        name: "Finance",
        face: "🛟",
        instructions: "Help.",
        model: { connectionId, model },
        access,
      },
    );
    await mira.ask(endpoints.removeModel, { workspaceId, connectionId }, { name: model });
    const target = await ask(mira, at, [
      organizeCall({ action: "snooze", until: `${year}-01-04T09:00` }),
      handOver({ title: "Figures", task: "Wait 1", agentId: finance }),
    ]);
    await untilRun(mira, target, "complete");
    await untilTasks(mira, target, "waiting");
    await expect(told(mira, target)).resolves.toHaveLength(1);
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });
  });

  it("keeps the threads of its tasks out of the lists and gives them to whoever asked", async () => {
    const at = await team();
    const target = await ask(jay, at, [handOver({ title: "Part", task: "Wait 100" })]);
    await untilResults(jay, target);
    const [task] = (await read(jay, target)).tasks;
    const child = { ...target, conversationId: task?.conversationId ?? "" };
    expect((await threadOf(mira, child)).owners.map(({ name }) => name)).toEqual(["Jay"]);
    const { conversations, counts } = await listOf(mira, at, "active");
    expect(conversations.map(({ id }) => id)).toEqual([target.conversationId]);
    expect(counts).toEqual({ active: 1, snoozed: 0, settled: 0 });
  });

  it("goes on for someone who left, and their tasks have an owner who is here", async () => {
    const at = await team();
    const words = randomUUID();
    const held = holdAnswer(words);
    const target = await ask(jay, at, [handOver({ title: "Part", task: "Wait 1" })], { words });
    await mira.ask(endpoints.removeMember, { ...target, userId: jay.id }, null);
    held.release();
    await untilResults(mira, target);
    const [task] = (await read(mira, target)).tasks;
    const child = { ...target, conversationId: task?.conversationId ?? "" };
    expect((await threadOf(mira, child)).owners.map(({ name }) => name)).toEqual(["Mira Berg"]);
  });

  it("answers nobody who cannot open it", async () => {
    const at = await team();
    const stranger = await person("Alex");
    const target = await finished(mira, at);
    await expect(
      outcome(stranger.call(endpoints.organize, target, { action: "settle", base: 1 })),
    ).resolves.toEqual(problem(404, "not_found"));
  });
});
