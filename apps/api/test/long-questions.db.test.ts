import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { Conversation } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import {
  addPage,
  askNew,
  found,
  jobsOf,
  join,
  outcome,
  person,
  pickModel,
  problem,
  read,
  requestsAbout,
  say,
  stop,
  setBudget,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";

/** What a scripted step costs. */
const COST = 0.000125;

let owner: Person;
let member: Person;

beforeAll(async () => {
  [owner, member] = await Promise.all([person("Owner"), person("Member")]);
  await work({ limits: { privateSilence: 1500, retries: [300, 600] } });
});

async function team(model: string, contextWindow?: number | null) {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, member);
  await pickModel(owner, workspaceId, model, contextWindow === undefined ? {} : { contextWindow });
  return workspaceId;
}

const message = z.looseObject({ role: z.string(), content: z.unknown() });
type Message = z.infer<typeof message>;
const request = z.object({
  messages: z.array(message),
  tools: z.array(z.unknown()).default([]),
});

/** What the model got for a question, without the instructions. */
const sentTo = (question: string) =>
  requestsAbout(question).map(({ body, status, at }) => {
    const { messages, tools } = request.parse(body);
    return { messages: messages.slice(1), hasTools: tools.length > 0, status, at };
  });

const repliesIn = ({ messages }: { messages: Array<Message> }) =>
  messages.filter(({ role }) => role === "assistant").length;
const says =
  (text: string) =>
  ({ role, content }: Message) =>
    role === "user" && content === text;

const kindsOf = ({ events }: Conversation) => events.map(({ kind }) => kind);

const untilSteps = (target: Target, count: number) =>
  vi.waitFor(
    async () => {
      const kinds = kindsOf(await read(member, target));
      expect(kinds.filter((kind) => kind === "step").length).toBeGreaterThanOrEqual(count);
    },
    { timeout: 10_000, interval: 30 },
  );

const untilRetrying = (target: Target) =>
  vi.waitFor(
    async () => {
      expect((await read(member, target)).run.draft).toMatchObject({ doing: "retrying" });
    },
    { timeout: 10_000, interval: 30 },
  );

describe.concurrent("a message during a run", () => {
  it("is in the next step, once, and repeats no step", async () => {
    const workspaceId = await team("steps-8-every-200");
    const question = "What changed in " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    await untilSteps(target, 4);
    const id = randomUUID();
    await Promise.all([1, 2].map(() => say(member, target, "Only look at 2026", id)));
    await expect(
      outcome(member.call(endpoints.say, target, { id, text: "Another" })),
    ).resolves.toEqual(problem(409, "already_created"));

    const complete = await untilRun(member, target, "complete");
    expect(kindsOf(complete).filter((kind) => kind === "message")).toHaveLength(1);
    const sent = sentTo(question);
    expect(sent.map(repliesIn)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const first = sent.find(({ messages }) => messages.some(says("Only look at 2026")));
    // After the step that was going on when it arrived.
    expect(first?.messages.at(-1)).toMatchObject({ content: "Only look at 2026" });
    expect(sent.at(-1)?.messages.filter(says("Only look at 2026"))).toHaveLength(1);
    for (const [index, { messages }] of sent.slice(1).entries()) {
      const before = sent[index]?.messages ?? [];
      expect(messages.slice(0, before.length)).toEqual(before);
    }
  });

  it("is answered when it arrives while the model writes its answer", async () => {
    const workspaceId = await team("steps-1-every-700");
    const question = "Is this final in " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    await vi.waitFor(
      () => {
        expect(sentTo(question)).toHaveLength(2);
      },
      { timeout: 10_000, interval: 30 },
    );
    await say(member, target, "And in 2027?");

    const complete = await untilRun(member, target, "complete");
    expect(kindsOf(complete)).toEqual(["question", "step", "message", "step", "step"]);
    const sent = sentTo(question);
    expect(sent).toHaveLength(3);
    expect(sent[2]?.messages.slice(-2)).toMatchObject([
      { role: "assistant", content: "Done after 1 steps." },
      { role: "user", content: "And in 2027?" },
    ]);
  });

  it("is a follow-up once the run has ended, but not when it was already added", async () => {
    const workspaceId = await team("steps-3-every-200");
    const target = await askNew(member, workspaceId, "Too late?");
    const id = randomUUID();
    await say(member, target, "In time", id);
    const complete = await untilRun(member, target, "complete");
    await expect(say(member, target, "In time", id)).resolves.toEqual(complete);
    // Continue in a window that has not heard of the answer yet.
    await expect(say(member, target, null)).resolves.toEqual(complete);
    const late = { id: randomUUID(), text: "Late" };
    await expect(outcome(owner.call(endpoints.say, target, late))).resolves.toEqual(
      problem(404, "not_found"),
    );
    await expect(read(member, target)).resolves.toEqual(complete);
    const { run, earlier, events } = await say(member, target, "Late");
    expect(run.status).toBe("queued");
    expect(earlier).toEqual([complete.run]);
    expect(events.at(-1)).toMatchObject({ kind: "question", text: "Late" });
  });
});

describe("Continue", () => {
  it("goes on once from the last finished step, when there is budget again", async () => {
    const workspaceId = await team("steps-6-every-100");
    const question = "Where were we in " + workspaceId;
    await setBudget(owner, workspaceId, { unit: "usd", amount: 3 * COST });
    const target = await askNew(member, workspaceId, question);
    const paused = await untilRun(member, target, "paused");
    expect(paused.run.reason).toBe("budget_used_up");
    expect(kindsOf(paused)).toEqual(["question", "step", "step", "step"]);

    const refused = problem(409, "budget_used_up");
    const other = { workspaceId, conversationId: randomUUID() };
    await expect(outcome(member.call(endpoints.ask, other, { question: "Why?" }))).resolves.toEqual(
      refused,
    );
    const input = { id: randomUUID(), text: "Keep it short" };
    await expect(outcome(member.call(endpoints.say, target, input))).resolves.toEqual(refused);
    await expect(read(member, target)).resolves.toEqual(paused);

    await setBudget(owner, workspaceId, { unit: "usd", amount: 1 });
    await Promise.all([1, 2].map(() => say(member, target, input.text, input.id)));
    await say(member, target, null);
    const complete = await untilRun(member, target, "complete");
    expect(kindsOf(complete).filter((kind) => kind === "continued")).toHaveLength(1);
    expect(complete.events[4]).toMatchObject({ text: "Keep it short", reason: "budget_used_up" });
    const sent = sentTo(question);
    expect(sent.map(repliesIn)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(sent[3]?.messages.at(-1)).toMatchObject({ role: "user", content: "Keep it short" });
    await expect(jobsOf(target)).resolves.toHaveLength(2);
    expect((await stored(workspaceId)).runs).toMatchObject([{ claim: 2 }]);
    expect(complete.run.used).toEqual({ usd: 7 * COST, tokens: 175, isAtLeast: false });
  });

  it("goes on when its message arrived before the pause without an answer", async () => {
    const workspaceId = await team("refuses-429-for-1");
    const target = await askNew(member, workspaceId, "Did it arrive?");
    await untilRetrying(target);
    const input = { id: randomUUID(), text: "Only 2026" };
    await say(member, target, input.text, input.id);
    await untilRun(member, target, "paused");
    await pickModel(owner, workspaceId, "steps-1");
    await expect(say(member, target, input.text, input.id)).resolves.toMatchObject({
      run: { status: "queued" },
    });
    const { events } = await untilRun(member, target, "complete");
    expect(events.slice(1, 3)).toMatchObject([
      { kind: "message", text: "Only 2026" },
      { kind: "continued", text: null },
    ]);
  });

  it("goes on only once when its message is sent again after every pause", async () => {
    const workspaceId = await team("refuses-429-for-1");
    const target = await askNew(member, workspaceId, "How often?");
    await untilRetrying(target);
    const id = randomUUID();
    await say(member, target, "Only 2026", id);
    await untilRun(member, target, "paused");
    await pickModel(owner, workspaceId, "refuses-401");
    await say(member, target, "Only 2026", id);
    const paused = await untilRun(member, target, "paused");
    await expect(say(member, target, "Only 2026", id)).resolves.toEqual(paused);
  });

  it("saves itself and its job together or not at all", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const workspaceId = await team("refuses-401");
    const target = await askNew(member, workspaceId, "Together?");
    const paused = await untilRun(member, target, "paused");
    const name = "refuse_" + randomUUID().replaceAll("-", "");
    await unrestricted(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.data->>'workspaceId' = '${workspaceId}' THEN RAISE EXCEPTION 'refused'; END IF;
          RETURN NEW;
        END $$`);
      await tx.$executeRawUnsafe(
        `CREATE TRIGGER ${name} BEFORE INSERT ON pgboss.job FOR EACH ROW EXECUTE FUNCTION ${name}()`,
      );
    });
    const input = { id: randomUUID(), text: "Go" };
    const { status } = await member.call(endpoints.say, target, input);
    await unrestricted((tx) => tx.$executeRawUnsafe(`DROP FUNCTION ${name} CASCADE`));
    logged.mockRestore();
    expect(status).toBe(500);
    await expect(read(member, target)).resolves.toEqual(paused);
  });
});

describe.concurrent("a long run", () => {
  it.each([
    ["the window is known", 3000],
    ["only the endpoint knows the window", null],
  ])(
    "takes 200 steps in a small window and keeps every one when %s",
    { timeout: 90_000 },
    async (_, contextWindow) => {
      const workspaceId = await team("notes-199-within-3000", contextWindow);
      const numbers = Array.from({ length: 199 }, (_step, index) => index + 1);
      await addPage(owner, workspaceId, { title: "All the notes", body: numbers.join(" ") });
      const question = "List them. Always answer in French. " + workspaceId;
      const target = await askNew(member, workspaceId, question);
      await untilSteps(target, 5);
      await say(member, target, "Leave out drafts");
      const { events, run } = await untilRun(member, target, "complete", 80_000);

      const summaries = events.filter(({ kind }) => kind === "summary");
      expect(summaries.length).toBeGreaterThan(3);
      const { log, usage } = await stored(workspaceId);
      const steps = log.filter(({ kind }) => kind === "step");
      expect(steps).toHaveLength(200);
      expect(events.flatMap((event) => (event.kind === "step" ? event.lookups : []))).toEqual(
        numbers.map((note) => ({ kind: "search", query: `note ${note}`, found: 1 })),
      );
      const withResult = steps.filter(({ content }) =>
        JSON.stringify(content).includes("All the notes"),
      );
      expect(withResult).toHaveLength(199);

      const sent = sentTo(question);
      const refused = sent.filter(({ status }) => status === 400);
      expect(refused).toHaveLength(contextWindow === null ? summaries.length : 0);
      expect(sent).toHaveLength(200 + summaries.length + refused.length);
      expect(JSON.stringify(sent)).not.toContain('"position"');

      const asked = sent.filter(({ hasTools }) => hasTools);
      expect(asked.filter(({ messages: [first] }) => first && says(question)(first))).toHaveLength(
        asked.length,
      );
      const since = asked.slice(
        asked.findIndex(({ messages }) => messages.some(says("Leave out drafts"))),
      );
      expect(since.length).toBeGreaterThan(180);
      expect(
        since.filter(({ messages }) => messages.filter(says("Leave out drafts")).length !== 1),
      ).toEqual([]);
      expect(asked.at(-1)?.messages[2]?.content).toContain("Took everything up to note");

      // Providers can only cache what stays the same, so only a summary changes the beginning.
      const changed = asked.slice(1).filter(({ messages }, index) => {
        const before = asked[index]?.messages ?? [];
        return JSON.stringify(messages.slice(0, before.length)) !== JSON.stringify(before);
      });
      expect(changed).toHaveLength(summaries.length);

      expect(run.used?.isAtLeast).toBe(false);
      expect(run.used?.usd).toBeCloseTo((200 + summaries.length) * 0.001, 9);
      expect(usage).toMatchObject([{ tokens: run.used?.tokens }]);
    },
  );

  it("makes room when the question fills most of the window", async () => {
    const workspaceId = await team("notes-10-within-1200", 1200);
    const question = `Check the notes of ${workspaceId}. ${"x".repeat(2700)}`;
    const target = await askNew(member, workspaceId, question);
    const complete = await untilRun(member, target, "complete");
    expect(kindsOf(complete)).toContain("summary");
  });

  it("shows what each step got, as it was then, and only to its asker", async () => {
    const workspaceId = await team("researcher");
    const page = await addPage(owner, workspaceId, {
      title: "Launch [plan]",
      body: "The launch moved.",
    });
    const target = await askNew(member, workspaceId, "Which launch?");
    await untilRun(member, target, "complete");
    await owner.ask(
      endpoints.savePage,
      { workspaceId, pageId: page.id },
      { title: "Renamed", body: "Nothing.", baseRevision: 1 },
    );
    const resultsOf = (position: number) =>
      member.ask(endpoints.stepResults, { ...target, position: String(position) }, null);
    await expect(Promise.all([1, 2, 3, 4].map(resultsOf))).resolves.toEqual([
      { results: [] },
      { results: [`- [Launch \\[plan\\]](page:${page.id}) The launch moved.`] },
      { results: ["The launch moved."] },
      { results: [] },
    ]);
    for (const [asker, position] of [
      [owner, "2"],
      [member, "9"],
    ] as const) {
      await expect(
        outcome(asker.call(endpoints.stepResults, { ...target, position }, null)),
      ).resolves.toEqual(problem(404, "not_found"));
    }
  });

  it("pauses when a step is still too long after a summary", async () => {
    const workspaceId = await team("outgrows");
    const question = "What outgrows it in " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    const { events, run } = await untilRun(member, target, "paused");
    expect(run.reason).toBe("too_long");
    expect(events.at(-1)).toMatchObject({ kind: "summary", text: "Summary of it." });
    expect(
      sentTo(question)
        .slice(-3)
        .map(({ hasTools, status }) => [hasTools, status]),
    ).toEqual([
      [true, 400],
      [false, 200],
      [true, 400],
    ]);
  });

  it("lets the model read one of its earlier steps again", async () => {
    const workspaceId = await team("rereads");
    await addPage(owner, workspaceId, { title: "Launch plan", body: "The launch moved." });
    const target = await askNew(member, workspaceId, "What did step 2 say?");
    const { events } = await untilRun(member, target, "complete");
    expect(events.slice(2, 4)).toMatchObject([
      { lookups: [{ kind: "step", position: 2 }] },
      { lookups: [{ kind: "step", position: 99 }] },
    ]);
    const [, again, missing] = JSON.stringify(events.at(-1)).split(" | ");
    expect(again).toContain("[Step 2, tool result (search_pages)]");
    expect(again).toContain("Launch plan");
    expect(missing).toContain("There is no step with this number.");
  });

  it("goes on when the model asks for a step number that cannot exist", async () => {
    const workspaceId = await team("misreads");
    const question = "What did step 3000000000 say in " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    const { events } = await untilRun(member, target, "complete");
    expect(events.at(-1)).toMatchObject({ kind: "step", text: "There is none." });
    expect(sentTo(question)).toHaveLength(2);
  });

  it("answers with the 500th step, pauses and goes on", { timeout: 120_000 }, async () => {
    const workspaceId = await team("steps-501");
    const question = "How far in " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    const { events, run } = await untilRun(member, target, "paused", 110_000);
    expect(run.reason).toBe("too_many_steps");
    expect(events).toHaveLength(501);
    expect(events.at(-1)).toMatchObject({ text: "Stopped after 499 steps.", lookups: [] });
    const last = sentTo(question).at(-1);
    expect(last?.hasTools).toBe(false);
    expect(last?.messages.at(-1)?.content).toContain("This is the last step for now");

    await say(member, target, null);
    const complete = await untilRun(member, target, "complete");
    expect(kindsOf(complete).slice(501)).toEqual(["continued", "step", "step"]);
  });
});

describe.concurrent("a follow-up", () => {
  it(
    "still gets every question, and the summary in place of older steps",
    { timeout: 90_000 },
    async () => {
      const workspaceId = await team("notes-40-within-1200", 1200);
      const [first, second] = ["List the notes of " + workspaceId, "And the later ones?"];
      const target = await askNew(member, workspaceId, first);
      const { run } = await untilRun(member, target, "complete", 40_000);
      const before = sentTo(first).length;

      await pickModel(owner, workspaceId, "notes-80-within-1200", { contextWindow: 1200 });
      await say(member, target, second);
      const complete = await untilRun(member, target, "complete", 40_000);
      expect(complete.events.at(-1)).toMatchObject({ text: "Done after 80 notes." });
      expect(complete.earlier).toEqual([run]);

      const sent = sentTo(first)
        .slice(before)
        .filter(({ hasTools }) => hasTools);
      const [next, last] = [sent[0]?.messages ?? [], sent.at(-1)?.messages ?? []];
      expect(next.slice(0, 2)).toMatchObject([
        { content: first },
        { content: expect.stringContaining("Took everything up to note") },
      ]);
      expect(next.at(-1)).toMatchObject({ role: "user", content: second });
      // Newer summaries have replaced the end of the first run by now.
      expect(last.slice(0, 2).map(({ content }) => content)).toEqual([first, second]);
      expect(JSON.stringify(last)).not.toContain("Done after 40 notes.");
    },
  );

  it("counts repeated calls from zero", async () => {
    const workspaceId = await team("repeats");
    const target = await askNew(member, workspaceId, "Once?");
    await untilSteps(target, 5);
    await stop(member, target);
    await say(member, target, "Twice?");
    const { run, events } = await untilRun(member, target, "paused");
    expect(run.reason).toBe("repeated_call");
    const start = events.findLastIndex(({ kind }) => kind === "question");
    expect(events.slice(start + 1)).toHaveLength(20);
  });
});

describe.concurrent("a model that fails for a while", () => {
  it.each([["408"], ["429"], ["503"], ["cut"], ["silence"], ["error"]])(
    "is asked again after %s, and the cost is a minimum",
    async (cause) => {
      const workspaceId = await team("recovers-from-" + cause);
      const question = `Will ${cause} pass in ${workspaceId}?`;
      const target = await askNew(member, workspaceId, question);
      await untilRetrying(target);
      const { events, run } = await untilRun(member, target, "complete");
      expect(events.at(-1)).toMatchObject({ kind: "step", text: "Recovered." });
      expect(run.used).toEqual({ usd: COST, tokens: 25, isAtLeast: true });
      const [first = 0, second = 0, third = 0] = sentTo(question).map(({ at }) => at);
      expect(second - first).toBeGreaterThanOrEqual(300);
      expect(third - second).toBeGreaterThanOrEqual(600);
    },
  );

  it("pauses at once when it refuses for good", async () => {
    const workspaceId = await team("refuses-401");
    const question = "May I in " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    const { run } = await untilRun(member, target, "paused");
    expect(run).toMatchObject({ reason: "model_failed", used: { tokens: 0, isAtLeast: false } });
    expect(sentTo(question)).toHaveLength(1);
  });

  it("waits as long as the endpoint asks, and pauses when that is too long", async () => {
    const [soon, never] = [await team("refuses-429-for-2"), await team("refuses-429-for-3600")];
    const target = await askNew(member, soon, "When can I in " + soon);
    const other = await askNew(member, never, "When can I in " + never);
    await untilRun(member, target, "paused");
    const times = sentTo("When can I in " + soon).map(({ at }) => at);
    expect(times).toHaveLength(3);
    expect((times[1] ?? 0) - (times[0] ?? 0)).toBeGreaterThanOrEqual(2000);
    await untilRun(member, other, "paused");
    expect(sentTo("When can I in " + never)).toHaveLength(1);
  });

  it("can be stopped during a wait", async () => {
    const workspaceId = await team("refuses-429-for-60");
    const question = "Can I stop in " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    await untilRetrying(target);
    const stopped = await stop(member, target);
    expect(stopped.run).toMatchObject({ status: "stopped", used: { isAtLeast: true } });
    await vi.waitFor(
      () => expect(jobsOf(target)).resolves.toMatchObject([{ state: "completed" }]),
      { timeout: 5000 },
    );
    expect(sentTo(question)).toHaveLength(1);
  });
});

describe.concurrent("the same tool call again and again", () => {
  it("is pointed out to the model at the third", async () => {
    const workspaceId = await team("repeats-until-told");
    const target = await askNew(member, workspaceId, "Again?");
    const complete = await untilRun(member, target, "complete");
    expect(kindsOf(complete)).toEqual(["question", "step", "step", "step", "step"]);
  });

  it("pauses at the twentieth, and is counted afresh after Continue", async () => {
    const workspaceId = await team("repeats");
    const question = "Again and again in " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    const { events, run } = await untilRun(member, target, "paused");
    expect(run.reason).toBe("repeated_call");
    expect(events).toHaveLength(21);
    expect(events.at(-1)).toMatchObject({ lookups: [{ kind: "search", query: "again" }] });
    const last = JSON.stringify(sentTo(question).at(-1)?.messages);
    expect(last.split("Note from Runhall")).toHaveLength(2);

    expect((await say(member, target, null)).run.status).toBe("queued");
    expect((await untilRun(member, target, "paused")).events).toHaveLength(42);
  });
});

describe.concurrent("what a run used", () => {
  it.each([
    ["the charge with the provider’s own bill", "byok", { usd: 0.0021, tokens: 25 }],
    ["tokens when there is no charge", "steps-2-unpriced", { usd: null, tokens: 75 }],
  ])("shows %s", async (_, model, used) => {
    const workspaceId = await team(model);
    const target = await askNew(member, workspaceId, "How much?");
    const { run } = await untilRun(member, target, "complete");
    expect(run.used).toEqual({ ...used, isAtLeast: false });
    expect((await stored(workspaceId)).usage).toMatchObject([
      { cost: used.usd ?? 0, tokens: used.tokens },
    ]);
  });

  it("is only the tokens when one step had no charge", async () => {
    const workspaceId = await team("steps-2");
    await setBudget(owner, workspaceId, { unit: "usd", amount: COST });
    const target = await askNew(member, workspaceId, "How much in all?");
    await untilRun(member, target, "paused");
    await setBudget(owner, workspaceId, null);
    await pickModel(owner, workspaceId, "steps-2-unpriced");
    await say(member, target, null);
    const { run } = await untilRun(member, target, "complete");
    expect(run.used).toEqual({ usd: null, tokens: 75, isAtLeast: false });
  });

  it.each(["ends-with-length", "ends-with-error"])("includes a reply that %s", async (model) => {
    const workspaceId = await team(model);
    await setBudget(owner, workspaceId, { unit: "usd", amount: COST });
    const question = "What did it cost in " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    await untilRun(member, target, "paused");
    expect(sentTo(question)).toHaveLength(1);
    expect((await stored(workspaceId)).usage).toMatchObject([{ cost: COST, tokens: 25 }]);
  });

  it("includes a summary that has no words", async () => {
    const workspaceId = await team("outgrows-without-summary");
    const target = await askNew(member, workspaceId, "What was all that?");
    const { events, run } = await untilRun(member, target, "paused");
    expect(run.reason).toBe("model_failed");
    expect(events.filter(({ kind }) => kind === "step")).toHaveLength(8);
    expect((await stored(workspaceId)).usage).toMatchObject([{ tokens: 9 * 25 }]);
  });

  it("does not count against the budget of the next month", async () => {
    const workspaceId = await team("steps-2");
    await setBudget(owner, workspaceId, { unit: "usd", amount: COST });
    const target = await askNew(member, workspaceId, "Is it a new month?");
    await untilRun(member, target, "paused");
    await unrestricted(
      (tx) =>
        tx.$executeRaw`UPDATE model_usage SET month = month - interval '1 month' WHERE workspace_id = ${workspaceId}::uuid`,
    );
    await say(member, target, null);
    const { events } = await untilRun(member, target, "paused");
    expect(events.at(-1)).toMatchObject({ kind: "step" });
  });
});
