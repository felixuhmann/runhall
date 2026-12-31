import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { Conversation } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import {
  addPage,
  askingHelper,
  askNew,
  found,
  holdAfter,
  jobsOf,
  join,
  outcome,
  person,
  pickModel,
  problem,
  read,
  replaceModel,
  requestsAbout,
  say,
  refusedBy,
  setBudget,
  stop,
  stored,
  unrestricted,
  untilRun,
  usedUp,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";

/** What a scripted step costs. */
const COST = 0.000125;

let owner: Person;
let member: Person;

beforeAll(async () => {
  [owner, member] = await Promise.all([person("Owner"), person("Member")]);
  await work({ limits: { steps: 30, privateSilence: 4000, retries: [300, 600] } });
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
    { timeout: 30_000, interval: 30 },
  );

const untilRetrying = (target: Target) =>
  vi.waitFor(
    async () => {
      expect((await read(member, target)).run.draft).toMatchObject({ doing: "retrying" });
    },
    { timeout: 30_000, interval: 30 },
  );

describe.concurrent("a message during a run", () => {
  it("is in the next step, once, and repeats no step", async () => {
    const workspaceId = await team("steps-8");
    const question = "What changed in " + workspaceId;
    const held = holdAfter(question, "step 5");
    const target = await askNew(member, workspaceId, question);
    await held.entered;
    const id = randomUUID();
    await Promise.all([1, 2].map(() => say(member, target, "Only look at 2026", id)));
    await expect(
      outcome(
        member.call(api.conversations.say, target, { files: [], skills: [], id, text: "Another" }),
      ),
    ).resolves.toEqual(problem(409, "already_created"));
    held.release();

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
    const workspaceId = await team("steps-1");
    const question = "Is this final in " + workspaceId;
    const held = holdAfter(question, "Done");
    const target = await askNew(member, workspaceId, question);
    await held.entered;
    await say(member, target, "And in 2027?");
    held.release();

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
    const workspaceId = await team("steps-3");
    const question = "Too late in " + workspaceId;
    const held = holdAfter(question, "step 1");
    const target = await askNew(member, workspaceId, question);
    const id = randomUUID();
    await say(member, target, "In time", id);
    held.release();
    const complete = await untilRun(member, target, "complete");
    await expect(say(member, target, "In time", id)).resolves.toEqual(complete);
    // Continue in a window that has not heard of the answer yet.
    await expect(say(member, target, null)).resolves.toEqual(complete);
    const late = { files: [], skills: [], id: randomUUID(), text: "Late" };
    await expect(outcome(owner.call(api.conversations.say, target, late))).resolves.toEqual(
      problem(404, "not_found"),
    );
    await expect(read(member, target)).resolves.toEqual(complete);
    const { run, earlier, events } = await say(member, target, "Late");
    expect(run.status).toBe("queued");
    expect(earlier).toEqual([complete.run]);
    expect(events.at(-1)).toMatchObject({ kind: "question", text: "Late" });
  });
});

describe.concurrent("Continue", () => {
  it("goes on once from the last finished step, when there is budget again", async () => {
    const workspaceId = await team("steps-6-every-100");
    const question = "Where were we in " + workspaceId;
    await setBudget(owner, workspaceId, { unit: "usd", amount: 3 * COST });
    const target = await askNew(member, workspaceId, question);
    const paused = await untilRun(member, target, "paused");
    expect(paused.run.reason).toEqual(usedUp());
    expect(kindsOf(paused)).toEqual(["question", "step", "step", "step"]);

    const refused = refusedBy();
    const other = { workspaceId, conversationId: randomUUID() };
    await expect(
      outcome(
        member.call(api.conversations.ask, other, await askingHelper(member, workspaceId, "Why?")),
      ),
    ).resolves.toEqual(refused);
    const input = { files: [], skills: [], id: randomUUID(), text: "Keep it short" };
    await expect(outcome(member.call(api.conversations.say, target, input))).resolves.toEqual(
      refused,
    );
    await expect(read(member, target)).resolves.toEqual(paused);

    await setBudget(owner, workspaceId, { unit: "usd", amount: 1 });
    await Promise.all([1, 2].map(() => say(member, target, input.text, input.id)));
    await say(member, target, null);
    const complete = await untilRun(member, target, "complete");
    expect(kindsOf(complete).filter((kind) => kind === "continued")).toHaveLength(1);
    expect(complete.events[4]).toMatchObject({ text: "Keep it short", reason: usedUp() });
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
    const input = { files: [], skills: [], id: randomUUID(), text: "Only 2026" };
    await say(member, target, input.text, input.id);
    await untilRun(member, target, "paused");
    const model = await replaceModel(owner, member, target, "steps-1");
    await expect(say(member, target, input.text, input.id, model)).resolves.toMatchObject({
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
    const model = await replaceModel(owner, member, target, "refuses-401");
    await say(member, target, "Only 2026", id, model);
    const paused = await untilRun(member, target, "paused");
    await expect(say(member, target, "Only 2026", id, model)).resolves.toEqual(paused);
  });
});

describe.concurrent("a model that fails for a while", () => {
  it.each([["429"], ["cut"], ["silence"], ["error"]])(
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
    const [soon, never] = [await team("refuses-429-for-1"), await team("refuses-429-for-3600")];
    const target = await askNew(member, soon, "When can I in " + soon);
    const other = await askNew(member, never, "When can I in " + never);
    await untilRun(member, target, "paused");
    const times = sentTo("When can I in " + soon).map(({ at }) => at);
    expect(times).toHaveLength(3);
    expect((times[1] ?? 0) - (times[0] ?? 0)).toBeGreaterThanOrEqual(1000);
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
      { timeout: 30_000 },
    );
    expect(sentTo(question)).toHaveLength(1);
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
      {
        cost: used.usd ?? 0,
        tokensIn: used.tokens * 0.8,
        tokensOut: used.tokens * 0.2,
        tokensWithoutPrice: used.usd === null ? used.tokens : 0,
      },
    ]);
  });

  it.each(["ends-with-length", "ends-with-error"])("includes a reply that %s", async (model) => {
    const workspaceId = await team(model);
    await setBudget(owner, workspaceId, { unit: "usd", amount: COST });
    const question = "What did it cost in " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    await untilRun(member, target, "paused");
    expect(sentTo(question)).toHaveLength(1);
    expect((await stored(workspaceId)).usage).toMatchObject([
      { cost: COST, tokensIn: 20, tokensOut: 5 },
    ]);
  });

  it("includes a summary that has no words", async () => {
    const workspaceId = await team("outgrows-without-summary");
    const target = await askNew(member, workspaceId, "What was all that?");
    const { events, run } = await untilRun(member, target, "paused");
    expect(run.reason).toBe("model_failed");
    expect(events.filter(({ kind }) => kind === "step")).toHaveLength(8);
    expect((await stored(workspaceId)).usage).toMatchObject([
      { tokensIn: 9 * 20, tokensOut: 9 * 5 },
    ]);
  });

  it("does not count against the budget of the next month", async () => {
    const workspaceId = await team("steps-2");
    await setBudget(owner, workspaceId, { unit: "usd", amount: COST });
    const target = await askNew(member, workspaceId, "Is it a new month?");
    await untilRun(member, target, "paused");
    await unrestricted(
      (tx) =>
        tx.$executeRaw`UPDATE model_usage SET day = day - interval '1 month' WHERE workspace_id = ${workspaceId}::uuid`,
    );
    await say(member, target, null);
    const { events } = await untilRun(member, target, "paused");
    expect(events.at(-1)).toMatchObject({ kind: "step" });
  });
});

// The rest makes many steps without waiting. One at a time, because together they only slow each other.
describe("a long run", () => {
  it.each([
    ["the window is known", 1700],
    ["only the endpoint knows the window", null],
  ])("takes 29 steps in a small window and keeps every one when %s", async (_, contextWindow) => {
    const workspaceId = await team("notes-28-within-1700", contextWindow);
    const numbers = Array.from({ length: 28 }, (_step, index) => index + 1);
    await addPage(owner, workspaceId, { title: "All the notes", body: numbers.join(" ") });
    const question = "List them. Always answer in French. " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    await untilSteps(target, 1);
    await say(member, target, "Leave out drafts");
    const { events, run } = await untilRun(member, target, "complete");

    const summaries = events.filter(({ kind }) => kind === "summary");
    expect(summaries.length).toBeGreaterThan(1);
    const { log, usage } = await stored(workspaceId);
    const steps = log.filter(({ kind }) => kind === "step");
    expect(steps).toHaveLength(29);
    expect(events.flatMap((event) => (event.kind === "step" ? event.lookups : []))).toEqual(
      numbers.map((note) => ({
        kind: "search",
        query: `note ${note}`,
        found: 1,
        inSales: 0,
        inRoutines: 0,
      })),
    );
    const withResult = steps.filter(({ content }) =>
      JSON.stringify(content).includes("All the notes"),
    );
    expect(withResult).toHaveLength(28);

    const sent = sentTo(question);
    const refused = sent.filter(({ status }) => status === 400);
    expect(refused).toHaveLength(contextWindow === null ? summaries.length : 0);
    expect(sent).toHaveLength(29 + summaries.length + refused.length);
    expect(JSON.stringify(sent)).not.toContain('"position"');

    const asked = sent.filter(({ hasTools }) => hasTools);
    expect(asked.filter(({ messages: [first] }) => first && says(question)(first))).toHaveLength(
      asked.length,
    );
    const since = asked.slice(
      asked.findIndex(({ messages }) => messages.some(says("Leave out drafts"))),
    );
    expect(since.length).toBeGreaterThan(10);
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
    expect(run.used?.usd).toBeCloseTo((29 + summaries.length) * 0.001, 9);
    const [used] = usage;
    expect((used?.tokensIn ?? 0) + (used?.tokensOut ?? 0)).toBe(run.used?.tokens);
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
      api.pages.save,
      { workspaceId, pageId: page.id },
      { title: "Renamed", body: "Nothing.", baseRevision: 1 },
    );
    const resultsOf = (position: number) =>
      member.ask(
        api.conversations.readStepResults,
        { ...target, position: String(position) },
        null,
      );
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
        outcome(asker.call(api.conversations.readStepResults, { ...target, position }, null)),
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

  it("answers with the last step it may take, pauses and goes on", async () => {
    const workspaceId = await team("steps-31");
    const question = "How far in " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    const { events, run } = await untilRun(member, target, "paused");
    expect(run.reason).toBe("too_many_steps");
    expect(events).toHaveLength(31);
    expect(events.at(-1)).toMatchObject({ text: "Stopped after 29 steps.", lookups: [] });
    const last = sentTo(question).at(-1);
    expect(last?.hasTools).toBe(false);
    expect(last?.messages.at(-1)?.content).toContain("This is the last step for now");

    await say(member, target, null);
    const complete = await untilRun(member, target, "complete");
    expect(kindsOf(complete).slice(31)).toEqual(["continued", "step", "step"]);
  });
});

describe("a follow-up", () => {
  it("still gets every question, and the summary in place of older steps", async () => {
    const workspaceId = await team("notes-20-within-1700", 1700);
    const [first, second] = ["List the notes of " + workspaceId, "And the later ones?"];
    const target = await askNew(member, workspaceId, first);
    const { run } = await untilRun(member, target, "complete");
    const before = sentTo(first).length;

    // More steps than one question may take, but not more for each of the two.
    const model = await replaceModel(owner, member, target, "notes-40-within-1700", {
      contextWindow: 1700,
    });
    await say(member, target, second, undefined, model);
    const complete = await untilRun(member, target, "complete");
    expect(complete.events.at(-1)).toMatchObject({ text: "Done after 40 notes." });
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
    expect(JSON.stringify(last)).not.toContain("Done after 20 notes.");
  });
});

describe("the same tool call again and again", () => {
  it("is pointed out to the model at the third", async () => {
    const workspaceId = await team("repeats-until-told");
    const target = await askNew(member, workspaceId, "Again?");
    const complete = await untilRun(member, target, "complete");
    expect(kindsOf(complete)).toEqual(["question", "step", "step", "step", "step"]);
  });

  it("pauses at the twentieth", async () => {
    const workspaceId = await team("repeats");
    const question = "Again and again in " + workspaceId;
    const target = await askNew(member, workspaceId, question);
    const { events, run } = await untilRun(member, target, "paused");
    expect(run.reason).toBe("repeated_call");
    expect(events).toHaveLength(21);
    expect(events.at(-1)).toMatchObject({ lookups: [{ kind: "search", query: "again" }] });
    const last = JSON.stringify(sentTo(question).at(-1)?.messages);
    expect(last.split("Note from Runhall")).toHaveLength(2);
  });
});
