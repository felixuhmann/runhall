import { randomUUID } from "node:crypto";
import type { Transaction } from "@company/db";
import { DEVICE_CLOSED, DEVICE_MESSAGE_LIMIT, endpoints } from "@company/shared";
import type { ThreadModel, TurnPart } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { bareDevice, heardSecondsAgo, listen, stepOf, untilOnline } from "./devices.ts";
import {
  db,
  found,
  helperOf,
  join,
  outcome,
  person,
  pickModel,
  problem,
  read,
  say,
  stop,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";

const api = await listen();

beforeAll(async () => {
  await work({ limits: { retries: [100, 100], quiet: 0, lookBackSteps: 1 } });
});

/** Mira and a computer of theirs whose every message the test says. */
async function desk() {
  const mira = await person("Mira");
  const workspaceId = await found(mira);
  const agentId = await helperOf(mira, workspaceId);
  const device = await bareDevice(mira, workspaceId, { origin: api.origin, model: "bare" });
  const line = await device.dial();
  const { requestId: deviceId } = device;
  const picked = { deviceId, harness: "scripted", model: "bare" } satisfies ThreadModel;
  await vi.waitFor(async () => {
    const { devices } = await mira.ask(endpoints.modelChoices, { workspaceId }, null);
    expect(devices).toHaveLength(1);
  });
  const ask = async (question: string) => {
    const target = { workspaceId, conversationId: randomUUID() };
    await mira.ask(endpoints.ask, target, {
      agentId,
      shared: false,
      question,
      files: [],
      skills: [],
      model: picked,
    });
    return target;
  };
  return { mira, workspaceId, agentId, device, deviceId, picked, line, ask };
}

const search = (callId: string, query = "zebra") => ({
  callId,
  tool: "search_pages",
  input: { query },
});
const page = (callId: string, title: string) => ({
  callId,
  tool: "write_page",
  input: { title, body: "Costs fell.", readers: "everyone" },
});

const questions = [{ question: "Which month?", choices: ["May", "June"] }];

const logOf = async ({ workspaceId, conversationId }: Target) =>
  (await stored(workspaceId)).log.filter((event) => event.conversationId === conversationId);
const stepsOf = async (target: Target) =>
  (await logOf(target)).filter(({ kind }) => kind === "step");
const turnsOf = (workspaceId: string) =>
  unrestricted((tx) => tx.turn.findMany({ where: { workspaceId }, include: { parts: true } }));
/** The titles of the pages, without the one that every workspace begins with. */
const written = async (workspaceId: string) =>
  (await stored(workspaceId)).revisions.flatMap(({ title }) => (title === "Home" ? [] : [title]));
const answersIn = async (who: Person, target: Target) =>
  (await read(who, target)).events.flatMap((event) => (event.kind === "step" ? [event.text] : []));

describe.concurrent("the parts of a turn", () => {
  it("brings results down once each, as soon as they are there, and saves a part once", async () => {
    const { mira, workspaceId, line, ask } = await desk();
    const target = await ask("Look twice");
    const { turnId, begin, say: tell } = await line.begin();
    expect(JSON.stringify(begin.prompt)).toContain("Look twice");
    const names = begin.tools.map(({ name }) => name);
    expect(names).toContain("search_pages");
    // Work in other threads comes with a later step of the plan.
    for (const other of ["delegate", "start_thread", "message_thread"]) {
      expect(names).not.toContain(other);
    }
    const step = stepOf("I look.", search("a"), page("b", "Report"));
    tell(2, step);
    tell(2, step);
    const results = [await line.next("result"), await line.next("result")];
    expect(results.map(({ number, result }) => [number, result.callId])).toEqual([
      [1, "a"],
      [2, "b"],
    ]);
    tell(2, step);
    tell(3, stepOf("Nothing there."));
    await expect(line.next("stop")).resolves.toMatchObject({ turnId });
    await untilRun(mira, target, "complete");
    expect(await answersIn(mira, target)).toEqual(["I look.", "Nothing there."]);
    expect(await written(workspaceId)).toEqual(["Report"]);
    expect(line.heard.filter(({ type }) => type === "result" || type === "begin")).toEqual([]);
    const steps = await stepsOf(target);
    expect(steps).toMatchObject(
      steps.map(() => ({ content: { harness: "scripted", model: "bare" } })),
    );
    expect(await turnsOf(workspaceId)).toEqual([]);
    expect((await stored(workspaceId)).usage).toEqual([]);
  });

  it("begins another turn for a message that came meanwhile, and for the next question", async () => {
    const { mira, line, ask } = await desk();
    const target = await ask("First");
    const one = await line.begin();
    await say(mira, target, "Hurry");
    one.say(2, stepOf("", search("a")));
    const two = await line.begin();
    expect(two.turnId).not.toBe(one.turnId);
    expect(JSON.stringify(two.begin.prompt)).toMatch(/First.*search_pages.*Hurry/u);
    await expect(line.next("stop")).resolves.toMatchObject({ turnId: one.turnId });
    two.say(2, stepOf("Done."));
    await untilRun(mira, target, "complete");
    await say(mira, target, "And now?");
    const three = await line.begin();
    expect(JSON.stringify(three.begin.prompt)).toMatch(/Done\..*And now\?/u);
    three.say(2, stepOf("Nothing."));
    await untilRun(mira, target, "complete");
    expect(await answersIn(mira, target)).toEqual(["", "Done.", "Nothing."]);
  });

  it.each(["the model finds it too long", "it does not fit into one message"])(
    "sums up in a turn of its own when %s",
    async (cause) => {
      const { mira, line, ask } = await desk();
      const target = await ask("First");
      const one = await line.begin();
      one.say(2, stepOf("The old step.", search("a")));
      await line.next("result");
      one.say(3, stepOf("The answer."));
      await untilRun(mira, target, "complete");
      const isTooLarge = cause.includes("fit");
      if (isTooLarge) {
        const output = JSON.stringify({
          type: "text",
          value: "語".repeat(DEVICE_MESSAGE_LIMIT / 3),
        });
        await unrestricted(
          (tx) => tx.$executeRaw`
            UPDATE event SET content = jsonb_set(content, '{messages,1,content,0,output}', ${output}::jsonb)
            WHERE conversation_id = ${target.conversationId}::uuid AND content #> '{messages,1}' IS NOT NULL`,
        );
      }
      await say(mira, target, "Second");
      if (!isTooLarge) {
        (await line.begin()).say(2, { kind: "failed", reason: "too_long" });
      }
      const summary = await line.begin();
      expect(summary.begin.instructions).toContain("summarization");
      expect(summary.begin.tools).toEqual([]);
      summary.say(2, { ...stepOf("I sum up."), isLast: false });
      summary.say(3, stepOf("The short version."));
      const again = await line.begin();
      const prompt = JSON.stringify(again.begin.prompt);
      expect(prompt).not.toContain("I sum up.");
      expect(prompt).toContain("The short version.");
      expect(prompt).not.toContain("The old step.");
      again.say(2, stepOf("Done."));
      await untilRun(mira, target, "complete");
    },
  );

  it("waits with a card when the model says nothing more", async () => {
    const { mira, line, ask } = await desk();
    const target = await ask("Ask me");
    const { say: tell } = await line.begin();
    tell(2, stepOf("", { callId: "a", tool: "ask_person", input: { questions } }));
    await line.next("result");
    tell(3, stepOf(""));
    const waiting = await untilRun(mira, target, "complete");
    expect(waiting.requests).toMatchObject([{ kind: "question" }]);
    await mira.ask(
      endpoints.decide,
      { workspaceId: target.workspaceId, requestId: waiting.requests[0]?.id ?? "" },
      { decision: "answer", answers: ["May"] },
    );
    const next = await line.begin();
    expect(JSON.stringify(next.begin.prompt)).toContain("May");
    next.say(2, stepOf("May it is."));
    await vi.waitFor(async () => expect((await read(mira, target)).run.status).toBe("complete"));
    expect((await answersIn(mira, target)).at(-1)).toBe("May it is.");
  });

  it("fails a step that uses the ID of an earlier call again", async () => {
    const { mira, line, ask } = await desk();
    const target = await ask("Look");
    const { say: tell } = await line.begin();
    tell(2, stepOf("", search("a")));
    await line.next("result");
    tell(3, stepOf("", search("a", "horse")));
    await expect(untilRun(mira, target, "paused")).resolves.toMatchObject({
      run: { reason: "model_failed" },
    });
    expect(await stepsOf(target)).toHaveLength(1);
  });

  it("keeps a step that calls nothing, and goes on until the last one", async () => {
    const { mira, line, ask } = await desk();
    const target = await ask("Look");
    const { say: tell } = await line.begin();
    tell(2, { ...stepOf("I look."), isLast: false });
    tell(3, { ...stepOf(""), isLast: false });
    tell(4, stepOf("Now I search.", search("a")));
    await line.next("result");
    tell(5, stepOf("Done."));
    await untilRun(mira, target, "complete");
    expect(await answersIn(mira, target)).toEqual(["I look.", "Now I search.", "Done."]);
    expect(line.heard.filter(({ type }) => type === "begin")).toEqual([]);
  });

  it("does not end without a word once a message has closed the question", async () => {
    const { mira, device, line, ask } = await desk();
    const target = await ask("Ask me");
    const { say: tell } = await line.begin();
    tell(2, stepOf("", { callId: "a", tool: "ask_person", input: { questions } }));
    await line.next("result");
    await say(mira, target, "Take July.");
    line.socket.terminate();
    const next = await (await device.dial()).begin();
    expect(JSON.stringify(next.begin.prompt)).toContain("Take July.");
    next.say(2, stepOf(""));
    await expect(untilRun(mira, target, "paused")).resolves.toMatchObject({
      run: { reason: "model_failed" },
    });
  });

  it.each([
    ["what goes into the tools", [stepOf("a".repeat(500_000), page("a", "Long"))]],
    ["empty space before a call", [stepOf(" ".repeat(500_000), page("a", "Long"))]],
    [
      "a step of empty space",
      [{ ...stepOf(" ".repeat(500_000)), isLast: false }, stepOf("Next.", page("a", "Long"))],
    ],
  ])("counts %s towards the limit of an answer", async (_, steps) => {
    const { mira, workspaceId, line, ask } = await desk();
    const target = await ask("Write");
    const { say: tell } = await line.begin();
    for (const [index, step] of steps.entries()) {
      tell(index + 2, step);
    }
    await expect(untilRun(mira, target, "paused")).resolves.toMatchObject({
      run: { reason: "model_failed" },
    });
    expect(await written(workspaceId)).toEqual([]);
  });

  it("does not learn from work on a device yet", async () => {
    const { mira, workspaceId, line, ask } = await desk();
    const target = await ask("Correct me");
    const { say: tell } = await line.begin();
    tell(2, stepOf("", search("a")));
    await line.next("result");
    tell(3, stepOf("Done."));
    await untilRun(mira, target, "complete");
    const jobs = await unrestricted(
      (tx) => tx.$queryRaw<Array<unknown>>`
        SELECT 1 FROM pgboss.job WHERE name LIKE 'look%' AND data->>'workspaceId' = ${workspaceId}`,
    );
    expect(jobs).toEqual([]);
  });
});

/** What the API does with a part from this connection. */
async function addPart(tx: Transaction, via: string, turnId: string) {
  const [{ isOpen }] = await tx.$queryRaw<[{ isOpen: boolean }]>`
    SELECT add_turn_part(${via}::uuid, ${turnId}::uuid, 2, ${JSON.stringify(stepOf("Late"))}::jsonb) AS "isOpen"`;
  return isOpen;
}

/** A computer that sends two steps, of which the worker has read one when the runner restarts. */
async function forgotten(unread: TurnPart, { isOffered = true } = {}) {
  const { mira, workspaceId, device, line, ask } = await desk();
  const target = await ask("Write");
  const { say: tell } = await line.begin();
  const next = await db.$transaction(
    async (tx) => {
      // The worker cannot save the first step before this ends.
      await tx.$executeRaw`SET LOCAL ROLE NONE`;
      await tx.$queryRaw`SELECT 1 FROM "run" WHERE "workspace_id" = ${workspaceId}::uuid FOR SHARE`;
      tell(2, { ...stepOf("One."), isLast: false });
      await line.next("ack");
      tell(3, unread);
      await line.next("ack");
      line.socket.terminate();
      const back = await device.dial([], isOffered ? undefined : []);
      if (isOffered) {
        // Once another turn has begun, the API knows that this one is lost.
        await ask("Another");
        await back.next("begin");
      } else {
        await vi.waitFor(async () => {
          const { devices } = await mira.ask(endpoints.modelChoices, { workspaceId }, null);
          expect(devices).toEqual([]);
        });
      }
      return back;
    },
    { timeout: 30_000 },
  );
  return { mira, workspaceId, target, next };
}

describe.concurrent("what ends a turn", () => {
  it("takes nothing more after Stop", async () => {
    const { mira, workspaceId, line, ask } = await desk();
    const target = await ask("Write");
    const { turnId, say: tell } = await line.begin();
    tell(2, stepOf("", search("a")));
    await line.next("result");
    await stop(mira, target);
    await expect(line.next("stop")).resolves.toMatchObject({ turnId });
    tell(3, stepOf("", page("b", "Late")));
    await expect(line.next("stop")).resolves.toMatchObject({ turnId });
    const { run } = await read(mira, target);
    expect(run.status).toBe("stopped");
    expect(await stepsOf(target)).toHaveLength(1);
    expect(await written(workspaceId)).toEqual([]);
    await vi.waitFor(async () => expect(await turnsOf(workspaceId)).toEqual([]));
  });

  it("takes nothing over a connection that another one has replaced", async () => {
    const { mira, workspaceId, device, line, ask } = await desk();
    const target = await ask("Write");
    const { turnId } = await line.begin();
    const connectionOf = async () => (await stored(workspaceId)).devices[0]?.connection ?? "";
    const old = await connectionOf();
    const closed = new Promise((resolve) => {
      line.socket.once("close", resolve);
    });
    const next = await device.dial([{ turnId, heard: 0 }]);
    expect(await closed).toBe(DEVICE_CLOSED.replaced);
    expect(await unrestricted((tx) => addPart(tx, old, turnId))).toBe(false);
    next.send({ type: "part", turnId, number: 2, part: stepOf("From now") });
    await untilRun(mira, target, "complete");
    expect(await answersIn(mira, target)).toEqual(["From now"]);
  });

  // At once, before the worker that had the run notices and ends the turn itself.
  it.each([
    ["another worker has the run", { claim: { increment: 1 } }],
    ["the run is not under way", { status: "queued" as const }],
  ])("takes no part once %s", async (_, data) => {
    const { workspaceId, line, ask } = await desk();
    await ask("Write");
    const { turnId } = await line.begin();
    const connection = (await stored(workspaceId)).devices[0]?.connection ?? "";
    const isOpen = await unrestricted(async (tx) => {
      await tx.run.updateMany({ where: { workspaceId }, data });
      return addPart(tx, connection, turnId);
    });
    expect(isOpen).toBe(false);
  });

  it("is over once another worker has the run", async () => {
    const { workspaceId, line, ask } = await desk();
    const target = await ask("Write");
    const { turnId, say: tell } = await line.begin();
    await unrestricted((tx) =>
      tx.run.updateMany({ where: { workspaceId }, data: { claim: { increment: 1 } } }),
    );
    tell(2, stepOf("", page("a", "Late")));
    await expect(line.next("stop")).resolves.toMatchObject({ turnId });
    await vi.waitFor(async () => expect(await turnsOf(workspaceId)).toEqual([]));
    expect(await stepsOf(target)).toEqual([]);
    expect(await written(workspaceId)).toEqual([]);
  });

  it("begins again when the computer has forgotten it", async () => {
    const { mira, device, line, ask } = await desk();
    const target = await ask("Write");
    const one = await line.begin();
    line.socket.terminate();
    // As after a restart of the runner.
    const next = await device.dial();
    const two = await next.begin();
    expect(two.turnId).not.toBe(one.turnId);
    two.say(2, stepOf("Here."));
    await untilRun(mira, target, "complete");
    expect(await answersIn(mira, target)).toEqual(["Here."]);
  });

  it("still does what the computer sent before it forgot the turn, once", async () => {
    const { mira, workspaceId, target, next } = await forgotten(stepOf("Two.", page("a", "Kept")));
    const { begin, say: tell } = await next.begin();
    expect(JSON.stringify(begin.prompt)).toContain("Created the page [Kept]");
    tell(2, stepOf("Done."));
    await untilRun(mira, target, "complete");
    expect(await answersIn(mira, target)).toEqual(["One.", "Two.", "Done."]);
    expect(await written(workspaceId)).toEqual(["Kept"]);
  });

  it("still takes an answer that came before the computer lost the model", async () => {
    const { mira, target } = await forgotten(stepOf("Two."), { isOffered: false });
    await untilRun(mira, target, "complete");
    expect(await answersIn(mira, target)).toEqual(["One.", "Two."]);
  });

  it("still runs a call that came before the computer lost the model, and then pauses", async () => {
    const { mira, workspaceId, target, next } = await forgotten(stepOf("", page("a", "Kept")), {
      isOffered: false,
    });
    await expect(untilRun(mira, target, "paused")).resolves.toMatchObject({
      run: { reason: "model_removed" },
    });
    expect(await written(workspaceId)).toEqual(["Kept"]);
    expect(next.heard.filter(({ type }) => type === "begin")).toEqual([]);
  });

  it("still says why the computer gave up before it forgot the turn", async () => {
    const { mira, target, next } = await forgotten({ kind: "failed", reason: "failed" });
    await expect(untilRun(mira, target, "paused")).resolves.toMatchObject({
      run: { reason: "model_failed" },
    });
    expect(next.heard.filter(({ type }) => type === "begin")).toEqual([]);
  });

  it("does not begin on a computer that has come back without the model", async () => {
    const { mira, workspaceId, deviceId, device, line, ask } = await desk();
    line.socket.terminate();
    await untilOnline(mira, workspaceId, deviceId, false);
    const target = await ask("Write");
    await vi.waitFor(async () => expect(await turnsOf(workspaceId)).toHaveLength(1));
    const back = await device.dial([], ["other"]);
    await expect(untilRun(mira, target, "paused")).resolves.toMatchObject({
      run: { reason: "model_removed" },
    });
    expect(back.heard.filter(({ type }) => type === "begin")).toEqual([]);
  });

  it("goes on with another model once the device has none, and only then", async () => {
    const { mira, workspaceId, line, ask } = await desk();
    const target = await ask("Write");
    (await line.begin()).say(2, stepOf("Here."));
    await untilRun(mira, target, "complete");
    const model = await pickModel(mira, workspaceId, "works");
    const send = (picked?: ThreadModel) =>
      outcome(
        mira.call(endpoints.say, target, {
          id: randomUUID(),
          text: "Go on",
          files: [],
          skills: [],
          ...(picked && { model: picked }),
        }),
      );
    expect(await send(model)).toEqual(problem(409, "changed_elsewhere"));
    line.offer([]);
    await vi.waitFor(async () => {
      const { devices } = await mira.ask(endpoints.modelChoices, { workspaceId }, null);
      expect(devices).toEqual([]);
    });
    expect(await send()).toEqual(problem(409, "model_removed"));
    await say(mira, target, "Go on", undefined, model);
    await expect(untilRun(mira, target, "complete")).resolves.toMatchObject({ model });
  });

  it("pauses when the device is disconnected, and goes on with another model", async () => {
    const { mira, workspaceId, agentId, deviceId, picked, line, ask } = await desk();
    const target = await ask("Write");
    const lastPicked = async () =>
      (await mira.ask(endpoints.agent, { workspaceId, agentId }, null)).lastPicked;
    expect(await lastPicked()).toEqual(picked);
    const { say: tell } = await line.begin();
    tell(2, stepOf("I look.", search("a")));
    await line.next("result");
    await mira.ask(endpoints.disconnectDevice, { workspaceId, deviceId }, null);
    const paused = await untilRun(mira, target, "paused");
    expect([paused.run.reason, paused.model]).toEqual(["model_removed", null]);
    expect(paused.run.used).toEqual({ usd: null, tokens: 25, isAtLeast: false });
    expect((await stepsOf(target)).map(({ content }) => content)).toMatchObject([
      { deviceId, harness: "scripted", model: "bare" },
    ]);
    expect(await lastPicked()).toBeNull();
    expect(
      await outcome(
        mira.call(endpoints.say, target, {
          id: randomUUID(),
          text: "Go on",
          files: [],
          skills: [],
          model: picked,
        }),
      ),
    ).toEqual(problem(409, "model_removed"));
    const model = await pickModel(mira, workspaceId, "works");
    await say(mira, target, "Go on", undefined, model);
    await expect(untilRun(mira, target, "complete")).resolves.toMatchObject({ model });
  });

  it("tries again while the computer is away, and then pauses until it is back", async () => {
    const { mira, workspaceId, deviceId, device, line, ask } = await desk();
    line.socket.terminate();
    await untilOnline(mira, workspaceId, deviceId, false);
    await heardSecondsAgo(deviceId, 120);
    const target = await ask("Write");
    const paused = await untilRun(mira, target, "paused");
    expect([paused.run.reason, paused.model]).toMatchObject(["model_failed", { deviceId }]);
    const back = await device.dial();
    await say(mira, target, null);
    (await back.begin()).say(2, stepOf("Here."));
    await untilRun(mira, target, "complete");
    expect(await answersIn(mira, target)).toEqual(["Here."]);
  });

  it("leaves no thread on a removed device, also one that its person cannot open any more", async () => {
    const mira = await person("Mira");
    const sam = await person("Sam");
    const workspaceId = await found(mira);
    await join(mira, workspaceId, sam);
    const target = { workspaceId, conversationId: randomUUID() };
    const agentId = randomUUID();
    await mira.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      {
        name: "Support",
        face: "🤖",
        instructions: "Help.",
        model: null,
        skillIds: [],
        access: { kind: "private" },
      },
    );
    await mira.ask(endpoints.shareAgent, { workspaceId, agentId }, { userIds: [sam.id] });
    const device = await bareDevice(sam, workspaceId, { origin: api.origin, model: "bare" });
    const line = await device.dial();
    const { requestId: deviceId } = device;
    await vi.waitFor(async () => {
      const { devices } = await sam.ask(endpoints.modelChoices, { workspaceId }, null);
      expect(devices).toHaveLength(1);
    });
    await sam.ask(endpoints.ask, target, {
      agentId,
      shared: false,
      question: "Hello",
      files: [],
      skills: [],
      model: { deviceId, harness: "scripted", model: "bare" },
    });
    (await line.begin()).say(2, stepOf("Hello."));
    await untilRun(sam, target, "complete");
    await mira.ask(endpoints.stopSharingAgent, { workspaceId, agentId, userId: sam.id }, null);
    expect((await sam.call(endpoints.conversation, target, null)).status).toBe(404);
    await sam.ask(endpoints.disconnectDevice, { workspaceId, deviceId }, null);
    expect((await stored(workspaceId)).conversations).toMatchObject([
      { deviceId: null, harness: null, model: null, connectionId: null },
    ]);
  });
});

/** Makes an agent on a model of the workspace that does what a question says. */
async function teammateOf(mira: Person, workspaceId: string) {
  const model = await pickModel(mira, workspaceId, "teammate");
  const agentId = randomUUID();
  await mira.ask(
    endpoints.createAgent,
    { workspaceId, agentId },
    {
      name: "Teammate",
      face: "🤖",
      instructions: "Help.",
      model,
      access: { kind: "private" },
      skillIds: [],
    },
  );
  return { agentId, model };
}

const calls = (name: string, input: object) => "Calls: " + JSON.stringify([{ name, input }]);

/** Waits until a thread has heard of so many questions of its tasks, and has said something to it. */
const untilAsked = (mira: Person, target: Target, times: number) =>
  vi.waitFor(
    async () => {
      const { run, tasks, events } = await read(mira, target);
      expect([run.status, tasks[0]?.state]).toEqual(["complete", "waiting"]);
      expect(events.filter(({ kind }) => kind === "results")).toHaveLength(times);
      return tasks[0]?.conversationId ?? "";
    },
    { timeout: 20_000 },
  );

/** A thread on the server whose one task asks a question. */
async function handedOver(mira: Person, workspaceId: string) {
  const childAgent = await teammateOf(mira, workspaceId);
  const parent = await teammateOf(mira, workspaceId);
  const target = { workspaceId, conversationId: randomUUID() };
  const task = calls("ask_person", { questions });
  const tasks = [{ title: "Ask", agentId: childAgent.agentId, task }];
  await mira.ask(endpoints.ask, target, {
    agentId: parent.agentId,
    shared: false,
    question: calls("delegate", { tasks }),
    files: [],
    skills: [],
  });
  const conversationId = await untilAsked(mira, target, 1);
  return {
    target,
    child: { workspaceId, conversationId },
    models: { parent: parent.model, child: childAgent.model },
  };
}

describe.concurrent("agents on the server and on a device", () => {
  it("lets no agent on a device start or continue the work of another", async () => {
    const { mira, workspaceId, picked, line } = await desk();
    const { target, child, models } = await handedOver(mira, workspaceId);
    const { connectionId } = models.parent;
    const [question] = (await read(mira, child)).requests;
    await mira.ask(endpoints.removeConnection, { workspaceId, connectionId }, null);
    const before = await stored(workspaceId);
    await say(mira, target, "Help", undefined, picked);
    const { begin, say: tell } = await line.begin();
    const names = begin.tools.map(({ name }) => name);
    expect(names).toEqual(expect.arrayContaining(["list_agents", "find_threads", "read_thread"]));
    const answer = { action: "answer", questionId: question?.id, answers: ["May"] };
    const refused = {
      tasks: answer,
      delegate: { tasks: [{ title: "Look", task: "Look" }] },
      start_thread: { text: "Look" },
      message_thread: { threadId: child.conversationId, text: "Look", wake: true, files: [] },
    };
    // The model can also make up a call.
    tell(
      2,
      stepOf(
        "",
        ...Object.entries(refused).map(([tool, input]) => ({ callId: tool, tool, input })),
      ),
    );
    for (const name of Object.keys(refused)) {
      expect(names).not.toContain(name);
      await line.next("result");
    }
    expect((await read(mira, child)).requests).toMatchObject([{ state: "open" }]);
    const after = await stored(workspaceId);
    expect([after.runs.length, after.usage]).toEqual([before.runs.length + 1, before.usage]);
  });

  it("lets no agent on the server start work on a device, only leave a note", async () => {
    const { mira, workspaceId, picked, line } = await desk();
    const { target, child, models } = await handedOver(mira, workspaceId);
    // Its person goes on with the task on their own computer, where it asks again.
    const { connectionId } = models.child;
    await mira.ask(endpoints.removeConnection, { workspaceId, connectionId }, null);
    await say(mira, child, "Go on", undefined, picked);
    const { say: tell } = await line.begin();
    tell(2, stepOf("", { callId: "a", tool: "ask_person", input: { questions } }));
    await line.next("result");
    tell(3, stepOf(""));
    await untilAsked(mira, target, 2);
    const [question] = (await read(mira, child)).requests.filter(({ state }) => state === "open");
    const said = async (name: string, input: object) => {
      await say(mira, target, calls(name, input));
      await untilRun(mira, target, "complete");
    };
    const { conversationId: threadId } = child;
    const about = "device of its person";
    const answer = { action: "answer", questionId: question?.id, answers: ["May"] };
    await said("tasks", answer);
    await said("message_thread", { threadId, text: "Look", wake: true, files: [] });
    expect(JSON.stringify(await logOf(target)).split(about)).toHaveLength(3);
    expect((await read(mira, child)).requests.filter(({ state }) => state === "open")).toHaveLength(
      1,
    );
    await said("message_thread", { threadId, text: "Good to know", wake: false, files: [] });
    const { run, events } = await read(mira, child);
    expect([run.status, events.at(-1)]).toMatchObject([
      "complete",
      { kind: "note", text: "Good to know" },
    ]);
    expect(line.heard.filter(({ type }) => type === "begin")).toEqual([]);
  });
});

// Alone, because it changes a table that every other test writes to.
it("does not let a step wait for every draft before it", async () => {
  const { mira, workspaceId, line, ask } = await desk();
  const target = await ask("Write");
  const { turnId, say: tell } = await line.begin();
  const slow = `slow_${workspaceId.replaceAll("-", "")}`;
  await unrestricted(async (tx) => {
    await tx.$executeRawUnsafe(`CREATE FUNCTION ${slow}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_sleep(0.2); RETURN NEW; END $$`);
    await tx.$executeRawUnsafe(`CREATE TRIGGER ${slow} BEFORE UPDATE OF "draft" ON "turn"
      FOR EACH ROW WHEN (NEW."id" = '${turnId}') EXECUTE FUNCTION ${slow}()`);
  });
  const startedAt = Date.now();
  for (let length = 1; length <= 50; length += 1) {
    line.send({ type: "draft", turnId, number: 2, text: "a".repeat(length) });
  }
  tell(2, stepOf("a".repeat(50)));
  await line.next("ack");
  const waited = Date.now() - startedAt;
  await untilRun(mira, target, "complete");
  await unrestricted((tx) => tx.$executeRawUnsafe(`DROP FUNCTION ${slow}() CASCADE`));
  expect(waited).toBeLessThan(5000);
});
