import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { Transaction } from "@company/db";
import { endpoints } from "@company/shared";
import type { MacCall, PickedModel, ThreadModel, TurnPart } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  bareDesk,
  bareDevice,
  goOnCompany,
  heardSecondsAgo,
  listen,
  stepOf,
  untilOffered,
  untilOnline,
  untilWaits,
} from "./devices.ts";
import {
  askNew,
  connectModels,
  DAY,
  found,
  jobsOf,
  join,
  outcome,
  person,
  pickModel,
  problem,
  read,
  refusedFor,
  requestsAbout,
  say,
  setPersonBudget,
  stop,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";

const api = await listen({ limits: { report: 60_000 } });

beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } });
});

type Desk = Awaited<ReturnType<typeof bareDesk>>;
type Line = Desk["line"];
const desk = () => bareDesk(api.origin);

/** On an API of its own, because that looks at one device after the other. */
const lockable = async () => bareDesk((await listen()).origin);
/** Waits until a statement like this waits for a lock that this transaction has. */
const untilWants = (tx: Transaction, statement: RegExp) =>
  vi.waitFor(async () => {
    await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
    const waiting = await tx.$queryRaw<Array<{ query: string }>>`
      WITH RECURSIVE behind AS (
        SELECT pg_backend_pid() AS pid
        UNION
        SELECT l.pid FROM pg_locks l JOIN behind ON behind.pid = ANY(pg_blocking_pids(l.pid))
        WHERE NOT l.granted
      )
      SELECT a."query" FROM pg_stat_activity a JOIN behind USING (pid)
      WHERE a.pid <> pg_backend_pid()`;
    expect(waiting.map(({ query }) => query).join("\n")).toMatch(statement);
  }, 10_000);
/** Runs `during` while everything that would change the row of the device waits. */
const locked = <T>({ deviceId }: Desk, during: (tx: Transaction) => Promise<T>) =>
  unrestricted(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "device" WHERE "id" = ${deviceId}::uuid FOR NO KEY UPDATE`;
      return during(tx);
    },
    { timeout: 20_000 },
  );

const page = (callId: string, title: string) => ({
  callId,
  tool: "write_page",
  input: { title, body: "Costs fell.", readers: "everyone" },
});
const command: MacCall = {
  tool: "Bash",
  input: { command: "touch made" },
  platform: "macos",
  isMasked: false,
  isCut: false,
};
const onMac = (callId: string) => ({ callId, tool: "mac", input: command });
const asks = (callId: string) => ({
  kind: "asks" as const,
  callId,
  sha: "a".repeat(64),
  stamp: null,
  folder: null,
});

const logOf = async ({ workspaceId, conversationId }: Target) =>
  (await stored(workspaceId)).log.filter((event) => event.conversationId === conversationId);
const waitsOf = async (target: Target) =>
  (await logOf(target)).flatMap(({ kind, content }) => (kind === "waited" ? [content] : []));
const runsOf = async ({ workspaceId, conversationId }: Target) =>
  (await stored(workspaceId)).runs.filter((run) => run.conversationId === conversationId);
const titlesOf = async (workspaceId: string) =>
  (await stored(workspaceId)).revisions.flatMap(({ title }) => (title === "Home" ? [] : [title]));
const untilSteps = (target: Target, count: number) =>
  vi.waitFor(async () => {
    expect((await logOf(target)).filter(({ kind }) => kind === "step")).toHaveLength(count);
  });
const answersIn = async (who: Person, target: Target) =>
  (await read(who, target)).events.flatMap((event) => (event.kind === "step" ? [event.text] : []));
const begunOn = (line: Line) => line.heard.filter(({ type }) => type === "begin");

/** The connection breaks, and Runhall has not heard from the computer for this long. */
async function loses({ deviceId }: Desk, line: Line, seconds = 61) {
  await line.hangUp();
  await heardSecondsAgo(deviceId, seconds);
}

const companyModel = async ({ mira, workspaceId }: Desk) => {
  const model = await pickModel(mira, workspaceId, "works");
  if (!model) {
    throw new Error("No model");
  }
  return model;
};

describe.concurrent("work without its device", () => {
  it("waits at once when the device is away, and goes on once by itself with every message", async () => {
    const it = await desk();
    const { mira, workspaceId, deviceId } = it;
    await it.line.hangUp();
    const target = await it.ask("First");
    const waiting = await untilWaits(mira, target);
    expect(waiting).toMatchObject({ device: "Sam’s MacBook", run: { reason: null, draft: null } });
    expect(waiting.events.map(({ kind }) => kind)).toEqual(["question"]);
    expect(await mira.ask(endpoints.thread, target, null)).toMatchObject({
      waitsForDevice: true,
      isWaiting: false,
    });
    const id = randomUUID();
    await say(mira, target, "Second", id);
    await say(mira, target, "Second", id);
    expect((await runsOf(target)).map(({ status, jobId }) => [status, jobId])).toEqual([
      ["queued", null],
    ]);
    expect(await waitsOf(target)).toEqual([{ deviceId, hasStarted: false }]);

    const back = await it.device.dial();
    back.offer(["bare"]);
    const { begin, say: tell } = await back.begin();
    const prompt = JSON.stringify(begin.prompt);
    expect(prompt.split("First")).toHaveLength(2);
    expect(prompt.split("Second")).toHaveLength(2);
    tell(2, stepOf("Here."));
    const done = await untilRun(mira, target, "complete");
    expect(done.events.map(({ kind }) => kind)).toEqual(["question", "message", "step"]);
    expect(done.run.waitsForDevice).toBe(false);
    expect(begunOn(back)).toEqual([]);
    expect((await stored(workspaceId)).usage).toEqual([]);
  });

  it("keeps its turn for a minute and waits after that, with each call done once", async () => {
    const it = await desk();
    const { mira, workspaceId, deviceId, line } = it;
    const target = await it.ask("Write");
    const one = await line.begin();
    one.say(2, stepOf("I write.", page("a", "Report")));
    await line.next("result");
    await loses(it, line, 40);
    // Longer than the worker ever waits between two looks.
    await sleep(3000);
    expect((await read(mira, target)).run).toMatchObject({
      status: "running",
      waitsForDevice: false,
    });
    await heardSecondsAgo(deviceId, 61);
    await untilWaits(mira, target);
    expect(await waitsOf(target)).toEqual([{ deviceId, hasStarted: true }]);

    // The runner has its turn no more, and what it sends of it counts for nothing.
    const back = await it.device.dial();
    back.send({ type: "part", turnId: one.turnId, number: 3, part: stepOf("Late") });
    const two = await back.begin();
    expect(two.begin.resume).toBeNull();
    expect(JSON.stringify(two.begin.prompt)).toMatch(/Write.*Created the page \[Report\]/u);
    two.say(2, stepOf("Done."));
    await untilRun(mira, target, "complete");
    expect(await answersIn(mira, target)).toEqual(["I write.", "Done."]);
    expect(await titlesOf(workspaceId)).toEqual(["Report"]);
  });

  it("goes on only when the device has said what it offers", async () => {
    const it = await desk();
    await it.line.hangUp();
    const target = await it.ask("Hello");
    await untilWaits(it.mira, target);
    const silent = await it.device.dial([], null);
    await untilOnline(it.mira, it.workspaceId, it.deviceId);
    // It answers every ping.
    await silent.next("ping");
    await untilWaits(it.mira, target);
    expect(begunOn(silent)).toEqual([]);
    silent.offer(["bare"]);
    (await silent.begin()).say(2, stepOf("Here."));
    await untilRun(it.mira, target, "complete");
  });

  it("ends the connection of a device that never says what it offers", async () => {
    // Long enough for the report of the others on a busy computer.
    const { origin } = await listen({ limits: { report: 3000 } });
    const it = await bareDesk(origin);
    const silent = await it.device.dial([], null);
    const closed = new Promise((resolve) => {
      silent.socket.once("close", resolve);
    });
    await closed;
    await untilOnline(it.mira, it.workspaceId, it.deviceId, false);
    // The one that did stays.
    const line = await it.device.dial();
    await sleep(3500);
    expect(line.socket.readyState).toBe(line.socket.OPEN);
  });

  // Each time the first one has the device and waits for a run. The API notes every second
  // that it heard from the device, which lets those that only queue for the device change places.
  it("goes on when both happen at the same moment and the report comes first", async () => {
    const it = await lockable();
    await it.line.hangUp();
    const earlier = await it.ask("Earlier");
    await untilWaits(it.mira, earlier);
    const back = await it.device.dial([], null);
    const target = await unrestricted(
      async (tx) => {
        await tx.$queryRaw`
          SELECT 1 FROM "run" WHERE "conversation_id" = ${earlier.conversationId}::uuid FOR UPDATE`;
        back.offer(["bare"]);
        await untilWants(tx, /WITH waiting AS/u);
        const asked = await it.ask("Hello");
        await untilWants(tx, /FROM "device".*FOR NO KEY UPDATE/su);
        return asked;
      },
      { timeout: 20_000 },
    );
    (await back.begin()).say(2, stepOf("Here."));
    (await back.begin()).say(2, stepOf("Here."));
    await untilRun(it.mira, earlier, "complete");
    await untilRun(it.mira, target, "complete");
    expect(await waitsOf(target)).toEqual([]);
    expect(begunOn(back)).toEqual([]);
  });

  it("goes on when both happen at the same moment and the wait comes first", async () => {
    const it = await lockable();
    await it.line.hangUp();
    const back = await it.device.dial([], null);
    const target = await unrestricted(
      async (tx) => {
        const asked = await locked(it, async (device) => {
          const { conversationId } = await it.ask("Hello");
          await untilWants(device, /FROM "device".*FOR NO KEY UPDATE/su);
          await tx.$queryRaw`
            SELECT 1 FROM "run" WHERE "conversation_id" = ${conversationId}::uuid FOR UPDATE`;
          return { workspaceId: it.workspaceId, conversationId };
        });
        await untilWants(tx, /FROM "run".*FOR UPDATE/su);
        back.offer(["bare"]);
        await untilWants(tx, /"reported_by" =/u);
        return asked;
      },
      { timeout: 20_000 },
    );
    (await back.begin()).say(2, stepOf("Here."));
    await untilRun(it.mira, target, "complete");
    expect(await waitsOf(target)).toHaveLength(1);
    expect(begunOn(back)).toEqual([]);
  });

  it("pauses when the connection breaks again and again after the start", async () => {
    const it = await desk();
    const target = await it.ask("Hello");
    let { line } = it;
    for (let start = 1; start <= 5; start += 1) {
      await line.begin();
      await loses(it, line);
      if (start < 5) {
        await untilWaits(it.mira, target);
        line = await it.device.dial();
      }
    }
    await untilWaits(it.mira, target);
    const last = await it.device.dial();
    const { run } = await untilRun(it.mira, target, "paused");
    expect(run.reason).toBe("device_lost");
    expect(begunOn(last)).toEqual([]);
    // Continue tries again.
    await say(it.mira, target, null);
    (await last.begin()).say(2, stepOf("Here."));
    await untilRun(it.mira, target, "complete");
  });

  it("never pauses because the device went away before the start", async () => {
    const it = await lockable();
    await it.line.hangUp();
    const target = await it.ask("Hello");
    await untilWaits(it.mira, target);
    for (let tries = 0; tries < 30 && (await waitsOf(target)).length < 8; tries += 1) {
      const back = await it.device.dial([], null);
      // The device is gone again before the worker can look at it.
      await locked(it, async (tx) => {
        back.offer(["bare"]);
        await untilWants(tx, /"reported_by" =/u);
        back.socket.terminate();
        await untilWants(tx, /SET "connection" =/u);
      });
      // Its end can still overtake its report, which then wakes nobody.
      await untilOnline(it.mira, it.workspaceId, it.deviceId, false);
      await untilWaits(it.mira, target);
    }
    expect(await waitsOf(target)).toHaveLength(8);
    (await (await it.device.dial()).begin()).say(2, stepOf("Here."));
    await untilRun(it.mira, target, "complete");
  });

  it("ends with Stop, and the device does nothing for it any more", async () => {
    const it = await desk();
    await it.line.hangUp();
    const target = await it.ask("Hello");
    await untilWaits(it.mira, target);
    await stop(it.mira, target);
    const back = await it.device.dial();
    const next = await it.ask("Another");
    const { begin, say: tell } = await back.begin();
    expect(begin.conversationId).toBe(next.conversationId);
    tell(2, stepOf("Here."));
    await untilRun(it.mira, next, "complete");
    expect((await read(it.mira, target)).run).toMatchObject({
      status: "stopped",
      waitsForDevice: false,
    });
  });

  it("waits for two days, and nothing of it expires", async () => {
    const it = await desk();
    const { mira, workspaceId, deviceId, line } = it;
    const target = await it.ask("Hello");
    (await line.begin()).say(2, stepOf("I write.", page("a", "Report")));
    await line.next("result");
    await loses(it, line);
    await untilWaits(mira, target);
    await heardSecondsAgo(deviceId, (2 * DAY) / 1000);
    await unrestricted(async (tx) => {
      const before = new Date(Date.now() - 2 * DAY);
      await tx.run.updateMany({ where: { workspaceId }, data: { createdAt: before } });
      await tx.event.updateMany({ where: { workspaceId }, data: { createdAt: before } });
      await tx.$executeRaw`
        UPDATE pgboss.job SET created_on = created_on - interval '2 days', completed_on = completed_on - interval '2 days'
        WHERE data->>'workspaceId' = ${workspaceId}`;
      await tx.$executeRaw`SELECT purge_turns()`;
    });
    const { run } = await untilWaits(mira, target);
    expect(run.reason).toBeNull();
    const back = await it.device.dial();
    const { begin, say: tell } = await back.begin();
    expect(JSON.stringify(begin.prompt)).toContain("Report");
    tell(2, stepOf("Done."));
    await untilRun(mira, target, "complete");
    expect(await titlesOf(workspaceId)).toEqual(["Report"]);
  });
});

describe.concurrent("a worker that lost its run", () => {
  it("leaves what the device said to the next one", async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const target = await it.ask("Hello");
    const { say: tell } = await line.begin();
    tell(2, stepOf("I look.", onMac("a")));
    await untilSteps(target, 1);
    // Another worker has taken it, and has not read the turn yet.
    await unrestricted((tx) =>
      tx.run.updateMany({ where: { workspaceId }, data: { claim: { increment: 1 } } }),
    );
    await vi.waitFor(async () => {
      expect((await jobsOf(target)).map(({ state }) => state)).toEqual(["completed"]);
    });
    expect(await unrestricted((tx) => tx.turn.count({ where: { workspaceId } }))).toBe(1);
    await stop(mira, target);
  });

  it("keeps the result of a command when Stop comes before the next one", async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const target = await it.ask("Hello");
    const { say: tell } = await line.begin();
    tell(2, stepOf("I look.", onMac("a"), onMac("b")));
    await untilSteps(target, 1);
    await unrestricted(async (tx) => {
      // The worker is dead: nobody reads what comes from here on.
      await tx.run.updateMany({ where: { workspaceId }, data: { claim: { increment: 1 } } });
      const turn = await tx.turn.findFirstOrThrow({ where: { workspaceId } });
      await tx.turnPart.create({
        data: {
          workspaceId,
          turnId: turn.id,
          direction: "up",
          number: 3,
          content: { kind: "did", callId: "a", status: "done", text: "Two files" },
        },
      });
    });
    await stop(mira, target);
    const results = (await logOf(target)).flatMap(({ kind, content }) =>
      kind === "result" ? [content] : [],
    );
    expect(results).toMatchObject([
      { toolCallId: "a", output: { status: "done", text: "Two files" } },
      { toolCallId: "b", output: { status: "unknown" } },
    ]);
  });
});

/** Sam waits for a device in a thread with an agent whose role Mira can take away from them. */
async function outOfReach() {
  const mira = await person("Mira");
  const sam = await person("Sam");
  const workspaceId = await found(mira);
  await join(mira, workspaceId, sam);
  const [agentId, roleId] = [randomUUID(), randomUUID()];
  const keep = (memberIds: Array<string>) =>
    mira.ask(
      endpoints.saveReadRole,
      { workspaceId, roleId },
      { name: "Finance", memberIds, unrestricted: false },
    );
  const give = () => keep([mira.id, sam.id]);
  const take = () => keep([mira.id]);
  await give();
  const agent = { name: "Support", face: "🤖", instructions: "Help.", model: null };
  await mira.ask(
    endpoints.createAgent,
    { workspaceId, agentId },
    { ...agent, skillIds: [], access: { kind: "public", reads: [roleId], edits: [] } },
  );
  const device = await bareDevice(sam, workspaceId, { origin: api.origin, model: "bare" });
  const line = await device.dial();
  const { requestId: deviceId } = device;
  await untilOffered(sam, workspaceId);
  await line.hangUp();
  const target = { workspaceId, conversationId: randomUUID() };
  const model: ThreadModel = { deviceId, harness: "scripted", model: "bare" };
  const words = { question: "Hello", files: [], skills: [] };
  await sam.ask(endpoints.ask, target, { ...words, agentId, shared: false, model });
  await untilWaits(sam, target);
  return { sam, workspaceId, deviceId, target, device, give, take };
}

describe.concurrent("a device that is disconnected or out of reach", () => {
  it("pauses without a model, and its person hears of it", async () => {
    const it = await desk();
    const { mira, workspaceId, deviceId } = it;
    await it.line.hangUp();
    const target = await it.ask("Hello");
    await untilWaits(mira, target);
    await mira.ask(endpoints.disconnectDevice, { workspaceId, deviceId }, null);
    const { run, model, device } = await read(mira, target);
    expect([run.status, run.reason, run.waitsForDevice, model, device]).toEqual([
      "paused",
      "model_removed",
      false,
      null,
      null,
    ]);
    const { news } = await mira.ask(endpoints.inbox, { workspaceId }, null);
    expect(news.map(({ thread }) => thread.id)).toEqual([target.conversationId]);
    await say(mira, target, "Go on", undefined, await companyModel(it));
    await untilRun(mira, target, "complete");
  });

  it("pauses also where its person cannot open the thread now", async () => {
    const { sam, workspaceId, deviceId, target, take, give } = await outOfReach();
    await take();
    expect((await sam.call(endpoints.conversation, target, null)).status).toBe(404);
    await sam.ask(endpoints.disconnectDevice, { workspaceId, deviceId }, null);
    expect(await runsOf(target)).toMatchObject([
      { status: "paused", reason: "model_removed", jobId: null },
    ]);
    await give();
    expect((await read(sam, target)).run.status).toBe("paused");
  });

  it("goes on at the first report after its person can open the thread again", async () => {
    const { sam, workspaceId, target, device, take, give } = await outOfReach();
    await take();
    const back = await device.dial();
    await vi.waitFor(async () => {
      const { devices } = await sam.ask(endpoints.modelChoices, { workspaceId }, null);
      expect(devices).toMatchObject([{ isOnline: true }]);
    });
    back.offer(["bare"]);
    expect(await runsOf(target)).toMatchObject([{ status: "queued", jobId: null }]);
    await give();
    back.offer(["bare"]);
    (await back.begin()).say(2, stepOf("Here."));
    await untilRun(sam, target, "complete");
  });
});

/** A message has the worker leave a turn whose paid answer it has not read, and the network is cut. */
const unread = async (it: Desk, isOver: boolean) => {
  const { mira, workspaceId, line } = it;
  const target = await it.ask("Hello");
  const { say: tell } = await line.begin();
  await say(mira, target, "And hurry");
  await locked(it, async (tx) => {
    tell(2, stepOf("I write.", page("a", "Report")));
    tell(3, { kind: "refused", reason: "extra_usage", resetsAt: null, isOver });
    await untilWants(tx, /FOR NO KEY UPDATE/u);
    await vi.waitFor(async () => {
      const saved = { workspaceId, number: 3, direction: "up" as const };
      expect(await unrestricted((other) => other.turnPart.count({ where: saved }))).toBe(1);
    });
    const seenAt = new Date(Date.now() - 61_000);
    await tx.device.update({
      where: { workspaceId_id: { workspaceId, id: it.deviceId } },
      data: { connection: null, seenAt },
    });
  });
  return target;
};

const limit = { kind: "refused" as const, reason: "limit" as const, resetsAt: null };
describe.concurrent("a plan or key that does not work", () => {
  const resetsAt = "2030-03-17T17:46:40.000Z";
  it.each(["signed_out", "limit", "extra_usage", "third_party"] as const)(
    "pauses for %s, and each way to go on makes one request",
    async (reason) => {
      const it = await desk();
      const { mira, line } = it;
      const target = await it.ask("Hello");
      const refused = { kind: "refused" as const, reason, resetsAt, isOver: true };
      (await line.begin()).say(2, refused);
      const { run } = await untilRun(mira, target, "paused");
      expect(run.reason).toEqual({
        kind: "plan_failed",
        because: reason,
        harness: "scripted",
        device: "Sam’s MacBook",
        resetsAt,
      });
      expect(begunOn(line)).toEqual([]);
      const id = randomUUID();
      await Promise.all([say(mira, target, null, id), say(mira, target, null, id)]);
      (await line.begin()).say(2, refused);
      await untilRun(mira, target, "paused");
      await say(mira, target, "And now?");
      const { begin, say: tell } = await line.begin();
      expect(begin.resume).toBeNull();
      tell(2, stepOf("Here."));
      await untilRun(mira, target, "complete");
      expect(begunOn(line)).toEqual([]);
      expect((await stored(it.workspaceId)).usage).toEqual([]);
    },
  );

  it("lets the calls of the last answer end, and then asks nothing more", async () => {
    const it = await desk();
    const { mira, line } = it;
    const target = await it.ask("Hello");
    const { say: tell } = await line.begin();
    const refusal = { kind: "refused" as const, reason: "extra_usage" as const, resetsAt: null };
    tell(2, { ...refusal, isOver: false });
    tell(3, stepOf("I look.", onMac("a"), page("b", "Report")));
    tell(4, { kind: "did", callId: "a", status: "done", text: "Two files" });
    await line.next("result");
    tell(5, { ...refusal, isOver: true });
    await expect(untilRun(mira, target, "paused")).resolves.toMatchObject({
      run: { reason: { because: "extra_usage" } },
    });
    expect(await titlesOf(it.workspaceId)).toEqual(["Report"]);
    expect(JSON.stringify(await logOf(target))).toContain("Two files");
    expect(begunOn(line)).toEqual([]);
  });

  it.each<[string, TurnPart]>([
    ["before the plan refuses", { ...limit, isOver: true }],
    ["while its command still runs", { ...limit, isOver: false }],
    ["before the device loses the model", { kind: "failed", reason: "failed" }],
  ])("adds what an answer cost that is known only after its call, %s", async (_, end) => {
    const it = await desk();
    const { mira, line } = it;
    const target = await it.ask("Hello");
    const { say: tell } = await line.begin();
    const [free, paid] = [
      { input: 0, output: 0 },
      { input: 40, output: 6 },
    ];
    tell(2, { ...stepOf("I look.", onMac("a")), tokens: free });
    const isLate = end.kind === "refused" && !end.isOver;
    const did = { kind: "did" as const, callId: "a", status: "done" as const, text: "Two files" };
    const cost = { ...stepOf(""), tokens: paid, isLast: false };
    for (const [at, part] of (isLate ? [cost, end, did] : [did, cost, end]).entries()) {
      tell(at + 3, part);
    }
    if (isLate) {
      tell(6, { ...limit, isOver: true });
    }
    const { run, events } = await untilRun(mira, target, "paused");
    expect(run.used).toMatchObject({ tokens: 46 });
    expect(events.filter(({ kind }) => kind === "step")).toHaveLength(1);
    expect(JSON.stringify(await logOf(target))).toContain("Two files");
  });

  it("pauses for a paid answer instead of waiting when the device goes away during its command", async () => {
    const it = await desk();
    const { mira, line } = it;
    const target = await it.ask("Hello");
    const { say: tell } = await line.begin();
    tell(2, { kind: "refused", reason: "extra_usage", resetsAt: null, isOver: false });
    tell(3, stepOf("I look.", onMac("a")));
    await untilSteps(target, 1);
    await loses(it, line);
    const { run } = await untilRun(mira, target, "paused");
    expect(run.reason).toMatchObject({ kind: "plan_failed", because: "extra_usage" });
    expect(await waitsOf(target)).toEqual([]);
    expect(JSON.stringify(await logOf(target))).toContain(
      "lost before it said what came of this call",
    );
    const back = await it.device.dial();
    await untilOnline(mira, it.workspaceId, it.deviceId);
    expect(begunOn(back)).toEqual([]);
  });

  it.each([false, true])(
    "pauses for a paid answer that a message kept from being read, also when it ended the turn: %s",
    async (isOver) => {
      const it = await lockable();
      const target = await unread(it, isOver);
      const { run } = await untilRun(it.mira, target, "paused");
      expect(run.reason).toMatchObject({ kind: "plan_failed", because: "extra_usage" });
      expect(await titlesOf(it.workspaceId)).toEqual(["Report"]);
      expect(await waitsOf(target)).toEqual([]);
      const back = await it.device.dial();
      await untilOnline(it.mira, it.workspaceId, it.deviceId);
      await sleep(1500);
      expect(begunOn(back)).toEqual([]);
      expect((await runsOf(target)).map(({ claim }) => claim)).toEqual([1]);
    },
  );

  it("says that the plan failed also when something else pauses the thread first", async () => {
    const it = await desk();
    const { mira, line } = it;
    const target = await it.ask("Hello");
    const { say: tell } = await line.begin();
    await say(mira, target, "And hurry");
    line.offer([]);
    await untilOffersNone(it);
    // Nobody reads it before the answer, and after that the message needs a model that is gone.
    tell(3, { kind: "refused", reason: "extra_usage", resetsAt: null, isOver: false });
    await line.next("ack");
    tell(2, stepOf("Here."));
    const { run } = await untilRun(mira, target, "paused");
    expect(run.reason).toMatchObject({ kind: "plan_failed", because: "extra_usage" });
  });

  it("asks nothing more when a message from before the pause is sent again", async () => {
    const it = await desk();
    const { mira, line } = it;
    const target = await it.ask("Hello");
    const { say: tell } = await line.begin();
    const id = randomUUID();
    await say(mira, target, "Only 2026", id);
    tell(2, { kind: "refused", reason: "extra_usage", resetsAt: null, isOver: true });
    const paused = await untilRun(mira, target, "paused");
    expect(await say(mira, target, "Only 2026", id)).toEqual(paused);
    // Continue still does.
    await say(mira, target, null);
    (await line.begin()).say(2, stepOf("Here."));
    await untilRun(mira, target, "complete");
  });
});

/** A thread that waits after its device changed a file and asked to run a command. */
async function interrupted(question = "Change the offer") {
  const it = await desk();
  const { mira, line } = it;
  const target = await it.ask(question);
  const one = await line.begin();
  one.say(2, stepOf("I change it.", onMac("a")));
  one.say(3, { kind: "did", callId: "a", status: "done", text: "Changed the zebra offer" });
  one.say(4, stepOf("And now this.", onMac("b")));
  one.say(5, asks("b"));
  await vi.waitFor(async () => {
    expect((await read(mira, target)).requests).toMatchObject([{ state: "open" }]);
  });
  await loses(it, line);
  await untilWaits(mira, target);
  const { workspaceId } = it;
  const connectionId = await connectModels(mira, workspaceId, { models: ["works", "follows"] });
  return { ...it, target, old: one, model: { connectionId, model: "works" } };
}
const untilOffersNone = ({ mira, workspaceId }: Desk) =>
  vi.waitFor(async () => {
    const { devices } = await mira.ask(endpoints.modelChoices, { workspaceId }, null);
    expect(devices).toEqual([]);
  });
const goOn = async (
  who: Person,
  target: Target,
  model: PickedModel,
  change: Partial<{ id: string; runId: string; claim: number }> = {},
  seen = who,
) => {
  const { run } = await read(seen, target);
  const input = { id: randomUUID(), runId: run.id, claim: run.claim, model, ...change };
  return outcome(who.call(endpoints.continueOnCompany, target, input));
};

describe.concurrent("going on with the company server", () => {
  it("answers once in the same thread, knows what the device did, and hears it no more", async () => {
    const it = await interrupted();
    const { mira, workspaceId, target, old, model } = it;
    const id = randomUUID();
    const seen = await read(mira, target);
    const again = { id, runId: seen.run.id, claim: seen.run.claim };
    const went = await goOnCompany(mira, target, model, id);
    expect(went).toMatchObject({ shared: false, model, device: null });
    expect(went.earlier).toMatchObject([{ id: seen.run.id, status: "stopped" }]);
    // The answer got lost and the browser asks again, also when another tab did the same.
    expect((await goOn(mira, target, model, again))[0]).toBe(200);
    expect(await goOn(mira, target, model, { ...again, id: randomUUID() })).toEqual(
      problem(409, "changed_elsewhere"),
    );

    const back = await it.device.dial([{ turnId: old.turnId, heard: 0 }]);
    await expect(back.next("stop")).resolves.toMatchObject({ turnId: old.turnId });
    back.send({ type: "draft", turnId: old.turnId, number: 6, text: "Late draft" });
    back.send({
      type: "part",
      turnId: old.turnId,
      number: 6,
      part: { kind: "did", callId: "b", status: "done", text: "Late result" },
    });
    await expect(back.next("stop")).resolves.toMatchObject({ turnId: old.turnId });

    const done = await untilRun(mira, target, "complete");
    expect(done.events.filter(({ kind }) => kind === "company")).toMatchObject([
      { by: mira.id, device: "Sam’s MacBook", model: "works" },
    ]);
    expect(done.requests).toMatchObject([{ state: "closed" }]);
    expect((await runsOf(target)).map(({ status }) => status)).toEqual(["stopped", "complete"]);
    const [asked] = requestsAbout("Changed the zebra offer");
    expect(JSON.stringify(asked?.body)).toContain("Do not repeat a call that is done.");
    const log = JSON.stringify(await logOf(target));
    expect(log).not.toContain("Late");
    expect(begunOn(back)).toEqual([]);
    expect(await unrestricted((tx) => tx.turn.count({ where: { workspaceId } }))).toBe(0);
    expect((await stored(workspaceId)).usage.length).toBeGreaterThan(0);

    // The next message can go back to the device, and to no other model of the workspace.
    const other = { connectionId: model.connectionId, model: "follows" };
    const next = (picked: ThreadModel) =>
      outcome(
        mira.call(endpoints.say, target, {
          id: randomUUID(),
          text: "Back home",
          files: [],
          skills: [],
          model: picked,
        }),
      );
    expect(await next(other)).toEqual(problem(409, "changed_elsewhere"));
    expect((await next(it.picked))[0]).toBe(200);
    const { begin, say: tell } = await back.begin();
    expect(begin.resume).toBeNull();
    expect(JSON.stringify(begin.prompt)).toMatch(/zebra offer.*Back home/u);
    tell(2, stepOf("Here."));
    await untilRun(mira, target, "complete");
  });

  it("is refused for others, another run, no budget and a model that is gone, and changes nothing", async () => {
    const it = await interrupted();
    const { mira, workspaceId, target, model } = it;
    const sam = await person("Sam");
    await join(mira, workspaceId, sam);
    await mira.ask(endpoints.setDefaultModel, { workspaceId }, model);
    const spent = await askNew(mira, workspaceId, "Hello");
    await untilRun(mira, spent, "complete");
    const before = await stored(workspaceId);
    expect((await goOn(sam, target, model, {}, mira))[0]).toBe(404);
    const elsewhere = problem(409, "changed_elsewhere");
    expect(await goOn(mira, target, model, { claim: 99 })).toEqual(elsewhere);
    expect(await goOn(mira, target, model, { runId: randomUUID() })).toEqual(elsewhere);
    const gone = { ...model, model: "gone" };
    expect(await goOn(mira, target, gone)).toEqual(problem(409, "model_removed"));
    await setPersonBudget(mira, workspaceId, mira, { amount: 1, unit: "tokens" });
    expect(await goOn(mira, target, model)).toEqual(refusedFor(mira));
    const after = await stored(workspaceId);
    expect([after.log, after.runs, after.requests]).toEqual([
      before.log,
      before.runs,
      before.requests,
    ]);
    await untilWaits(mira, target);
  });

  it("is the only way from a device to a model that the workspace pays", async () => {
    const it = await desk();
    const { mira, line } = it;
    const target = await it.ask("Hello");
    const refused = { kind: "refused", reason: "limit", resetsAt: null, isOver: true } as const;
    (await line.begin()).say(2, refused);
    await untilRun(mira, target, "paused");
    const model = await companyModel(it);
    const words = { id: randomUUID(), text: "Go on", files: [], skills: [] };
    expect(await outcome(mira.call(endpoints.say, target, { ...words, model }))).toEqual(
      problem(409, "changed_elsewhere"),
    );
    await goOnCompany(mira, target, model);
    await untilRun(mira, target, "complete");
    // Nothing waits or is paused here now.
    expect(await goOn(mira, target, model)).toEqual(problem(409, "changed_elsewhere"));
  });

  it("is the only way also when the device no longer offers the model", async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const target = await it.ask("Change the offer");
    const { say: tell } = await line.begin();
    tell(2, stepOf("I change it.", onMac("a")));
    tell(3, { kind: "did", callId: "a", status: "done", text: "Changed the yak offer" });
    tell(4, { kind: "refused", reason: "signed_out", resetsAt: null, isOver: true });
    await untilRun(mira, target, "paused");
    line.offer([]);
    await untilOffersNone(it);
    const model = await companyModel(it);
    const words = { id: randomUUID(), text: "Go on", files: [], skills: [] };
    expect(await outcome(mira.call(endpoints.say, target, { ...words, model }))).toEqual(
      problem(409, "changed_elsewhere"),
    );
    await goOnCompany(mira, target, model);
    const { events } = await untilRun(mira, target, "complete");
    expect(events.filter(({ kind }) => kind === "company")).toHaveLength(1);
    expect(JSON.stringify(requestsAbout("Changed the yak offer")[0]?.body)).toContain(
      "Do not repeat a call that is done.",
    );
    expect(await waitsOf({ ...target, workspaceId })).toEqual([]);
  });

  it("shows when the next message takes a model of the workspace, and closes what is open", async () => {
    const it = await desk();
    const { mira, line } = it;
    const target = await it.ask("Change the offer");
    const { say: tell } = await line.begin();
    tell(2, stepOf("I change it.", onMac("a")));
    tell(3, asks("a"));
    await line.next("result");
    tell(4, stepOf("The gnu offer waits for you."));
    await untilRun(mira, target, "complete");
    expect((await read(mira, target)).requests).toMatchObject([{ state: "open" }]);
    line.offer([]);
    await untilOffersNone(it);
    const model = await companyModel(it);
    const id = randomUUID();
    await say(mira, target, "Go on", id, model);
    await say(mira, target, "Go on", id, model);
    const done = await untilRun(mira, target, "complete");
    expect(done).toMatchObject({ model, device: null, requests: [{ state: "closed" }] });
    expect(done.events.filter(({ kind }) => kind === "company")).toMatchObject([
      { by: mira.id, device: "Sam’s MacBook", model: "works" },
    ]);
    const [asked] = requestsAbout("The gnu offer waits for you.");
    expect(JSON.stringify(asked?.body)).toContain("Do not repeat a call that is done.");
    // It can go back once the device offers it again.
    line.offer(["bare"]);
    await untilOffered(mira, it.workspaceId);
    await say(mira, target, "Back home", undefined, it.picked);
    (await line.begin()).say(2, stepOf("Here."));
    await untilRun(mira, target, "complete");
  });

  it("does not ask the model there to make a call on the Mac that someone allowed", async () => {
    const it = await interrupted("Change the okapi offer");
    const { mira, workspaceId, target, model } = it;
    const requestId = (await read(mira, target)).requests[0]?.id ?? "";
    await mira.ask(
      endpoints.decide,
      { workspaceId, requestId },
      { decision: "allow", allowance: "once" },
    );
    await goOnCompany(mira, target, model);
    await untilRun(mira, target, "complete");
    const sent = JSON.stringify(requestsAbout("Change the okapi offer"));
    expect(sent).toContain("allowed call 1 in step");
    expect(sent).not.toContain("Make exactly this call again now");
  });

  it.each(["Allow", "Stop", "the report"])(
    "happens once or not at all when %s comes at the same moment",
    async (other) => {
      const it = await interrupted();
      const { mira, workspaceId, target, model } = it;
      const seen = await read(mira, target);
      const requestId = seen.requests[0]?.id ?? "";
      const back = await it.device.dial([], null);
      const meanwhile = {
        Allow: () =>
          mira.call(
            endpoints.decide,
            { workspaceId, requestId },
            { decision: "allow", allowance: "once" },
          ),
        Stop: () => mira.call(endpoints.stopRun, target, { runId: seen.run.id }),
        "the report": () => Promise.resolve(back.offer(["bare"])),
      }[other];
      const [went] = await Promise.all([goOn(mira, target, model), meanwhile?.()]);
      const hasMoved = went[0] === 200;
      if (hasMoved) {
        await untilRun(mira, target, "complete");
      }
      expect({
        answer: hasMoved || went,
        runs: (await runsOf(target)).length,
        sent: (await logOf(target)).filter(({ kind }) => kind === "sent"),
        begun: hasMoved ? begunOn(back) : [],
      }).toEqual({
        answer: hasMoved || problem(409, "changed_elsewhere"),
        runs: hasMoved ? 2 : 1,
        sent: [],
        begun: [],
      });
    },
  );
});
