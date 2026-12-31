import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { Conversation, ThreadModel, TurnBegin } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { scripted } from "../../runner/test/scripted.ts";
import { runtimeOptions } from "../src/app/options.ts";
import { listen, startDevice, untilOffered, untilOnline } from "./devices.ts";
import {
  addIssue,
  addPage,
  askNew,
  browser,
  env,
  found,
  helperOf,
  holdAnswer,
  join,
  modelServer,
  outcome,
  PASSWORD,
  person,
  pickModel,
  problem,
  read,
  replaceModel,
  say,
  startApp,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { MODEL_KEY } from "./model-server.ts";

const server = await listen();

beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } });
});

const MODELS = ["follows", "works", "slow-researcher", "steps-4"];
type Order = NonNullable<Parameters<typeof scripted>[1]>;

/** A coding tool on the computer of Mira. It asks the same scripted models as the server. */
const harness = (models = MODELS, order?: Order) =>
  scripted(
    {
      url: modelServer.origin + "/v1",
      key: MODEL_KEY,
      models: models.map((name) => ({ name, title: name, contextWindow: null })),
    },
    order,
  );

async function desk({
  origin = server.origin,
  models,
  order,
}: { origin?: string; models?: Array<string>; order?: Order } = {}) {
  const mira = await person("Mira");
  const workspaceId = await found(mira);
  await pickModel(mira, workspaceId, "follows");
  const agentId = await helperOf(mira, workspaceId);
  const begun: Array<TurnBegin> = [];
  const tool = harness(models, order);
  const device = await startDevice(mira, workspaceId, {
    origin,
    harnesses: [
      {
        ...tool,
        run: (begin, io) => {
          begun.push(begin);
          return tool.run(begin, io);
        },
      },
    ],
  });
  const { requestId: deviceId } = device;
  await untilOffered(mira, workspaceId);
  const on = (model: string): ThreadModel => ({ deviceId, harness: "scripted", model });
  const ask = async (question: string, model = "follows") => {
    const target = { workspaceId, conversationId: randomUUID() };
    await mira.ask(api.conversations.ask, target, {
      agentId,
      shared: false,
      question,
      files: [],
      skills: [],
      model: on(model),
    });
    return target;
  };
  return { mira, workspaceId, agentId, device, deviceId, on, ask, begun };
}

const calls = (...steps: Array<Array<{ name: string; input: object }>>) =>
  "Calls: " + JSON.stringify(steps);
const search = (query: string) => ({ name: "search_pages", input: { query } });
const report = (title: string) => ({
  name: "write_page",
  input: { title, body: "Costs fell.", readers: "everyone" },
});

const turnsOf = ({ workspaceId }: { workspaceId: string }) =>
  unrestricted((tx) => tx.turn.findMany({ where: { workspaceId }, include: { parts: true } }));
const eventsOf = async (target: Target) =>
  (await stored(target.workspaceId)).log.filter(
    ({ conversationId }) => conversationId === target.conversationId,
  );
/** What a person sees of the work, without its IDs. */
const shape = ({ events, requests }: Conversation) => ({
  events: events.map((event) => (event.kind === "step" ? [event.text, event.lookups] : event.kind)),
  cards: requests.map(({ kind, tool, title, state, isDone }) => [kind, tool, title, state, isDone]),
});
const textsOf = ({ events }: Pick<Conversation, "events">) =>
  events.flatMap((event) => (event.kind === "step" ? [event.text] : []));

describe.concurrent("who can use a device", () => {
  it("refuses a device in a Shared thread, and that of someone else, and begins no turn", async () => {
    const { mira, workspaceId, on } = await desk();
    const sam = await person("Sam");
    await join(mira, workspaceId, sam);
    const agentId = randomUUID();
    await mira.ask(
      api.agents.create,
      { workspaceId, agentId },
      {
        name: "Support",
        face: "🤖",
        instructions: "Help.",
        model: null,
        skillIds: [],
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    const send = (who: Person, shared: boolean, model: ThreadModel) =>
      outcome(
        who.call(
          api.conversations.ask,
          { workspaceId, conversationId: randomUUID() },
          { agentId, shared, question: "Hello", files: [], skills: [], model },
        ),
      );
    expect(await send(mira, true, on("works"))).toEqual(problem(422, "device_in_shared"));
    expect(await send(sam, false, on("works"))).toEqual(problem(409, "model_removed"));
    expect(await send(mira, false, on("fails"))).toEqual(problem(409, "model_removed"));
    const { conversations, runs } = await stored(workspaceId);
    expect([conversations, runs, await turnsOf({ workspaceId })]).toEqual([[], [], []]);

    const [mine, theirs] = await Promise.all(
      [mira, sam].map((who) => who.ask(api.models.listChoices, { workspaceId }, null)),
    );
    expect(mine?.devices).toMatchObject([{ isOnline: true, harnesses: [{ pays: "plan" }] }]);
    expect(theirs?.devices).toEqual([]);
  });

  it("refuses the same for a message in a thread that has lost its model", async () => {
    const { mira, workspaceId, deviceId, on } = await desk();
    const agentId = randomUUID();
    const model = await pickModel(mira, workspaceId, "works");
    await mira.ask(
      api.agents.create,
      { workspaceId, agentId },
      {
        name: "Support",
        face: "🤖",
        instructions: "Help.",
        model,
        skillIds: [],
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    const target = { workspaceId, conversationId: randomUUID() };
    const question = { question: "Hello", files: [], skills: [] };
    await mira.ask(api.conversations.ask, target, { agentId, shared: true, ...question });
    await untilRun(mira, target, "complete");
    const { connectionId } = model;
    await mira.ask(api.models.removeConnection, { workspaceId, connectionId }, null);
    const next = mira.call(api.conversations.say, target, {
      id: randomUUID(),
      text: "Go on",
      files: [],
      skills: [],
      model: on("works"),
    });
    expect(await outcome(next)).toEqual(problem(422, "device_in_shared"));
    // Past the server, the database refuses it too.
    await expect(
      unrestricted((tx) =>
        tx.conversation.updateMany({
          where: { id: target.conversationId },
          data: { deviceId, harness: "scripted", model: "works" },
        }),
      ),
    ).rejects.toThrow("conversation_model");
    expect(await turnsOf({ workspaceId })).toEqual([]);
  });

  it("offers and takes no scripted harness in an ordinary installation", async () => {
    const { mira, workspaceId, agentId, on } = await desk();
    const test = {
      ...env,
      TEST_TOOL_PORT: 4000,
      DATABASE_URL: "postgres://127.0.0.1/runhall_test_1",
    };
    expect(runtimeOptions(test).harnesses).toEqual(["claude", "codex", "scripted"]);
    for (const real of [
      { NODE_ENV: "production" as const },
      { TEST_TOOL_PORT: undefined },
      { DATABASE_URL: "postgres://127.0.0.1/runhall" },
    ]) {
      expect(runtimeOptions({ ...test, ...real }).harnesses).toEqual(["claude", "codex"]);
    }
    const visitor = browser(startApp({ harnesses: [] }));
    const { email } = mira;
    await visitor.send("POST", "/api/auth/sign-in/email", { email, password: PASSWORD });
    const { devices } = await visitor.ask(api.models.listChoices, { workspaceId }, null);
    expect(devices).toEqual([]);
    const target = { workspaceId, conversationId: randomUUID() };
    const asked = visitor.call(api.conversations.ask, target, {
      agentId,
      shared: false,
      question: "Hello",
      files: [],
      skills: [],
      model: on("works"),
    });
    expect(await outcome(asked)).toEqual(problem(409, "model_removed"));
    expect(await turnsOf({ workspaceId })).toEqual([]);
  });
});

describe.concurrent("a thread on a device", () => {
  it("does the same work as on the server, with one card, one receipt and one page", async () => {
    const it = await desk();
    const { mira, workspaceId, agentId, ask } = it;
    await mira.ask(
      api.agentTools.set,
      { workspaceId, agentId, tool: "write_page" },
      { rule: "ask", base: "on" },
    );
    const work = async (target: Target) => {
      const waiting = await untilRun(mira, target, "complete");
      const [card] = waiting.requests;
      await mira.ask(
        api.requests.decide,
        { workspaceId, requestId: card?.id ?? "" },
        { decision: "allow", allowance: "once" },
      );
      await vi.waitFor(async () => {
        const { earlier, run } = await read(mira, target);
        expect([earlier.length, run.status]).toEqual([1, "complete"]);
      });
      return read(mira, target);
    };
    const script = calls([search("zebra")], [report("Report")]);
    const onDevice = await work(await ask(script));
    const onServer = await work(await askNew(mira, workspaceId, script));
    expect(shape(onDevice)).toEqual(shape(onServer));
    expect(onDevice.requests).toHaveLength(1);
    const { revisions, usage } = await stored(workspaceId);
    expect(revisions.filter(({ title }) => title === "Report")).toHaveLength(2);
    // Only the thread on the server counts.
    expect(usage).toMatchObject([{ tokensIn: expect.any(Number), model: "follows" }]);
    const steps = onServer.events.filter(({ kind }) => kind === "step").length;
    expect(usage[0]?.tokensIn).toBe(steps * 20);
  });

  it("leaves the device behind when its person shares the thread", async () => {
    const { mira, workspaceId, ask } = await desk();
    const source = await ask("Hello", "works");
    await untilRun(mira, source, "complete");
    const model = await pickModel(mira, workspaceId, "steps-0");
    const agentId = randomUUID();
    await mira.ask(
      api.agents.create,
      { workspaceId, agentId },
      {
        name: "Support",
        face: "🤖",
        instructions: "Help.",
        model,
        skillIds: [],
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    const { review } = await mira.ask(api.threads.previewShare, source, { agentId });
    const copy = { workspaceId, conversationId: randomUUID() };
    const shared = await mira.ask(api.threads.share, source, {
      id: copy.conversationId,
      agentId,
      review,
      leftOut: [],
      files: [],
    });
    expect(shared).toMatchObject({ shared: true, model });
    await say(mira, copy, "And now?");
    await untilRun(mira, copy, "complete");
    const { usage } = await stored(workspaceId);
    expect(usage).toMatchObject([{ agentId, tokensIn: 20 }]);
  });

  it("takes many steps in one turn and leaves nothing of it behind", async () => {
    const { mira, workspaceId, ask, begun } = await desk();
    const target = await ask("Research this", "steps-4");
    const { run, events } = await untilRun(mira, target, "complete");
    expect(events.filter(({ kind }) => kind === "step")).toHaveLength(5);
    expect(run.used).toEqual({ usd: null, tokens: 125, isAtLeast: false });
    expect(begun).toHaveLength(1);
    await vi.waitFor(async () => expect(await turnsOf({ workspaceId })).toEqual([]));
  });

  it("shows the answer while the model writes it", async () => {
    const { mira, workspaceId, ask } = await desk();
    await addPage(mira, workspaceId, { title: "Launch", body: "The launch is in May." });
    const target = await ask("When is the launch?", "slow-researcher");
    await vi.waitFor(
      async () => {
        const { run } = await read(mira, target);
        expect(run.draft?.text).toContain("Thought 3.");
      },
      { timeout: 40_000, interval: 50 },
    );
    const { events } = await untilRun(mira, target, "complete");
    expect(textsOf({ events }).at(-1)).toContain("Thought 40.");
  });

  it.each(["as the model made them", "the other way round"])(
    "answers two calls of one step, %s",
    async (order) => {
      const { mira, workspaceId, ask, begun } = await desk({
        order: (calls) => (order.startsWith("as") ? calls : calls.toReversed()),
      });
      const target = await ask(calls([report("One"), search("zebra")], [search("horse")]));
      const { events } = await untilRun(mira, target, "complete");
      expect(textsOf({ events })).toHaveLength(3);
      expect(begun).toHaveLength(1);
      const { revisions } = await stored(workspaceId);
      expect(revisions.filter(({ title }) => title === "One")).toHaveLength(1);
    },
  );

  it("keeps its turn when the connection is cut for a while", async () => {
    const first = await listen();
    const { mira, workspaceId, deviceId, ask, begun } = await desk({ origin: first.origin });
    const words = "Cut " + workspaceId;
    const answer = holdAnswer(words);
    const target = await ask(calls([search("zebra")]) + "\n" + words);
    await answer.entered;
    await first.stop();
    await untilOnline(mira, workspaceId, deviceId, false);
    answer.release();
    await listen({}, first.port);
    await untilRun(mira, target, "complete");
    expect(begun).toHaveLength(1);
    expect((await eventsOf(target)).filter(({ kind }) => kind === "step")).toHaveLength(2);
  });

  it("takes an answer at the limit of its length", async () => {
    const { mira, ask, begun } = await desk({ models: ["writes-at-length"] });
    const target = await ask("Write a book", "writes-at-length");
    const { events } = await untilRun(mira, target, "complete");
    const [text = ""] = textsOf({ events });
    expect(text).toMatch(/^The foreword\..*The afterword\.$/su);
    // The next question has to carry all of it.
    await say(mira, target, "And another");
    await untilRun(mira, target, "complete");
    expect(begun).toHaveLength(2);
    expect(JSON.stringify(begun[1]?.prompt)).toContain("The afterword.");
  });

  it("works on an issue only once its person picks it in that thread, and never leaves it by itself", async () => {
    const { mira, workspaceId, deviceId, on, begun } = await desk();
    const agentId = randomUUID();
    const model = await pickModel(mira, workspaceId, "works");
    const access = { kind: "private" as const };
    const settings = { name: "Scout", face: "🔭", instructions: "Help.", skillIds: [] };
    await mira.ask(api.agents.create, { workspaceId, agentId }, { ...settings, model, access });
    const lastPicked = async () =>
      (await mira.ask(api.agents.read, { workspaceId, agentId }, null)).lastPicked;
    const own = { workspaceId, conversationId: randomUUID() };
    await mira.ask(api.conversations.ask, own, {
      agentId,
      shared: false,
      question: "Hello",
      files: [],
      skills: [],
      model: on("follows"),
    });
    await untilRun(mira, own, "complete");

    // The model of the agent, although its next thread would start on the device.
    const { number } = await addIssue(mira, workspaceId, { title: "Offer" });
    const place = { workspaceId, number: String(number) };
    const change = { property: "agent" as const, from: null, to: agentId };
    const { threads } = await mira.ask(api.issues.change, place, change);
    const target = { workspaceId, conversationId: threads[0]!.id };
    await expect(untilRun(mira, target, "complete")).resolves.toMatchObject({ model });
    expect(begun).toHaveLength(1);
    expect(await lastPicked()).toEqual(on("follows"));

    const comment = () =>
      outcome(
        mira.call(api.issues.comment, place, {
          id: randomUUID(),
          parentId: null,
          body: `<agent:${agentId}> go on`,
        }),
      );
    const everything = async () => [
      (await mira.ask(api.issues.read, place, null)).activity,
      await eventsOf(target),
    ];
    const next = await replaceModel(mira, mira, target, "follows");
    await say(mira, target, "Go on here", undefined, on("follows"));
    await untilRun(mira, target, "complete");
    expect((await comment())[0]).toBe(200);
    await expect(untilRun(mira, target, "complete")).resolves.toMatchObject({
      model: on("follows"),
    });
    expect(begun).toHaveLength(3);

    await mira.ask(
      api.agents.save,
      { workspaceId, agentId },
      { ...settings, model: next, base: { version: 1, name: "Scout", face: "🔭" } },
    );
    await mira.ask(endpoints.disconnectDevice, { workspaceId, deviceId }, null);
    const before = await everything();
    expect(await comment()).toEqual(problem(409, "model_removed"));
    expect(await everything()).toEqual(before);
  });

  it("works on a deal as the server does, and answers there", async () => {
    const { mira, workspaceId, on, begun } = await desk();
    const agentId = randomUUID();
    const model = await pickModel(mira, workspaceId, "works");
    const access = { kind: "private" as const };
    const settings = { name: "Scout", face: "🔭", instructions: "Help.", skillIds: [] };
    await mira.ask(api.agents.create, { workspaceId, agentId }, { ...settings, model, access });
    const [companyId, dealId] = [randomUUID(), randomUUID()];
    const { stages } = await mira.ask(api.deals.list, { workspaceId }, null);
    const nobody = { ownerId: null, labelIds: [] };
    await mira.ask(
      api.companies.create,
      { workspaceId },
      {
        ...nobody,
        id: companyId,
        name: "Northstar",
        website: null,
        about: null,
        relationship: "prospect",
      },
    );
    await mira.ask(
      api.deals.create,
      { workspaceId },
      {
        ...nobody,
        id: dealId,
        name: "Portal",
        description: "",
        companyId,
        stageId: stages[0]?.id ?? "",
        once: null,
        monthly: null,
        closesOn: null,
        source: null,
        sentById: null,
        contactIds: [],
      },
    );
    const comment = (words: string) =>
      mira.ask(
        api.salesActivity.log,
        { workspaceId },
        {
          kind: "comment",
          id: randomUUID(),
          about: { kind: "deal", id: dealId },
          parentId: null,
          body: `<agent:${agentId}> ${words}`,
        },
      );
    const deal = () => mira.ask(api.deals.read, { workspaceId, dealId }, null);
    await comment("look");
    const [thread] = (await deal()).threads;
    const target = { workspaceId, conversationId: thread!.id };
    await untilRun(mira, target, "complete");
    expect(begun).toEqual([]);
    await replaceModel(mira, mira, target, "follows");
    await say(mira, target, "Go on here", undefined, on("follows"));
    await untilRun(mira, target, "complete");
    const input = { kind: "comment", on: "deal", id: dealId, text: "The offer is ready." };
    await comment(calls([{ name: "log_activity", input }]));
    await untilRun(mira, target, "complete");
    expect(begun).toHaveLength(2);
    expect(begun[1]?.instructions).toContain(
      `This thread is the work on the deal <deal:${dealId}>`,
    );
    const { threads, activity } = await deal();
    expect(threads.map(({ id }) => id)).toEqual([target.conversationId]);
    expect(
      activity.find((line) => line.kind === "comment" && line.by.name === "Scout"),
    ).toMatchObject({ body: "The offer is ready." });
  });

  it("starts the next thread on what its person picked last", async () => {
    const { mira, workspaceId, agentId, deviceId, on, ask } = await desk();
    const lastPicked = async () =>
      (await mira.ask(api.agents.read, { workspaceId, agentId }, null)).lastPicked;
    expect(await lastPicked()).toBeNull();
    const target = await ask("Hello");
    await untilRun(mira, target, "complete");
    expect(await lastPicked()).toEqual(on("follows"));
    const deviceOf = async () => (await mira.ask(api.threads.read, target, null)).device;
    expect(await deviceOf()).toBe("Sam’s MacBook");
    await mira.ask(endpoints.disconnectDevice, { workspaceId, deviceId }, null);
    expect(await lastPicked()).toBeNull();
    expect(await deviceOf()).toBeNull();
  });
});
