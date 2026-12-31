import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { controlServer, giveComputer } from "./control-server.ts";
import { bareDesk, heardSecondsAgo, listen, stepOf } from "./devices.ts";
import { read, say, stored, unrestricted, untilRun, work } from "./harness.ts";
import { macDesks } from "./mac-desk.ts";
import { untilAnswer } from "./mac-threads.ts";
import { savedDraft, teach, untilDraft } from "./teaching.ts";

const { origin } = await listen({ limits: { report: 60_000 } });

beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } });
});

const resetsAt = "2030-03-17T17:46:40.000Z";
const refusedFor = (reason: "limit" | "extra_usage", isOver: boolean) => ({
  kind: "refused" as const,
  reason,
  resetsAt,
  isOver,
});
const pausedFor = (because: "limit" | "extra_usage") => ({
  kind: "plan_failed",
  because,
  harness: "scripted",
  device: "Sam’s MacBook",
  resetsAt,
});
const saves = stepOf("", { callId: "save", tool: "save_draft", input: savedDraft });

/** A thread on Mira's computer that is over, whose agent has a browser to show something in. */
async function desk() {
  const it = await bareDesk(origin);
  const { mira, workspaceId, agentId, line } = it;
  const computer = await controlServer();
  await giveComputer({ workspaceId, agentId, userId: mira.id }, computer.port);
  const thread = await it.ask("Begin");
  (await line.begin()).say(2, stepOf("Ready."));
  await line.next("stop");
  await untilRun(mira, thread, "complete");
  return { ...it, thread, owner: mira, computer, take: { ...thread, recordingId: randomUUID() } };
}
type Desk = Awaited<ReturnType<typeof desk>>;

const begunOn = ({ line }: Desk) => line.heard.filter(({ type }) => type === "begin");
/** What a draft leaves behind: a plan pays for itself, and its turn is over. */
const leftOf = async (workspaceId: string) => [
  ...(await stored(workspaceId)).usage,
  ...(await unrestricted((tx) => tx.turn.findMany({ where: { workspaceId } }))),
];
async function draftOn({ line }: Pick<Desk, "line">) {
  const turn = await line.begin();
  expect(turn.begin.own).toBe(false);
  return turn;
}

describe.concurrent("the draft of a skill on a device", () => {
  it("is written there in a session of its own, with one request", async () => {
    const it = await desk();
    const { mira, workspaceId, thread, take, line, picked } = it;
    const customer = "Jay " + randomUUID();
    await teach(it, customer);
    const { begin, turnId, say: tell } = await draftOn(it);
    const { conversationId } = thread;
    expect(begin).toMatchObject({ conversationId, model: picked.model, resume: null });
    expect(begin.tools.map(({ name }) => name)).toEqual(["save_draft"]);
    expect(JSON.stringify(begin.prompt)).toContain(customer);
    // A step can come before the call.
    tell(2, { ...stepOf("I write it."), isLast: false });
    tell(3, saves);
    expect(await untilDraft(mira, take, "ready")).toMatchObject({ name: "send-order" });
    expect(await line.next("stop")).toEqual({ type: "stop", turnId });
    expect(begunOn(it)).toEqual([]);
    expect(await leftOf(workspaceId)).toEqual([]);
    expect((await read(mira, thread)).events.at(-1)).toMatchObject({ text: "Ready." });
  });

  it("needs its computer, and is written there once it is back", async () => {
    const it = await desk();
    const { mira, take, line, device, deviceId, workspaceId } = it;
    await line.hangUp();
    await heardSecondsAgo(deviceId, 61);
    await teach(it);
    expect(await untilDraft(mira, take, "failed")).toMatchObject({ problem: "device_away" });
    const back = await device.dial();
    await mira.ask(api.recordings.retryDraft, take, null);
    (await draftOn({ line: back })).say(2, saves);
    await untilDraft(mira, take, "ready");
    expect(await leftOf(workspaceId)).toEqual([]);
  });

  it("says why the plan refuses, and asks it again only after Try again", async () => {
    const it = await desk();
    const { mira, take, workspaceId } = it;
    await teach(it);
    (await draftOn(it)).say(2, refusedFor("limit", true));
    expect(await untilDraft(mira, take, "failed")).toMatchObject({ problem: pausedFor("limit") });
    expect(begunOn(it)).toEqual([]);
    await mira.ask(api.recordings.retryDraft, take, null);
    (await draftOn(it)).say(2, saves);
    await untilDraft(mira, take, "ready");
    expect(await leftOf(workspaceId)).toEqual([]);
  });

  it("stands when it was paid as extra usage, and the thread asks before the next one", async () => {
    const it = await desk();
    const { mira, take, thread, line } = it;
    await teach(it);
    const { say: tell } = await draftOn(it);
    tell(2, refusedFor("extra_usage", false));
    tell(3, saves);
    await untilDraft(mira, take, "ready");
    await say(mira, thread, "And now?");
    expect((await untilRun(mira, thread, "paused")).run.reason).toEqual(pausedFor("extra_usage"));
    expect(begunOn(it)).toEqual([]);
    await say(mira, thread, null);
    expect((await line.begin()).begin.own).toBe(true);
  });

  it("asks nothing while its thread waits for that answer, and Try again gives it", async () => {
    const it = await desk();
    const { mira, take, thread, line } = it;
    await say(mira, thread, "Go on");
    (await line.begin()).say(2, refusedFor("extra_usage", true));
    await untilRun(mira, thread, "paused");
    await teach(it);
    const problem = pausedFor("extra_usage");
    expect(await untilDraft(mira, take, "failed")).toMatchObject({ problem });
    expect(begunOn(it)).toEqual([]);
    await mira.ask(api.recordings.retryDraft, take, null);
    (await draftOn(it)).say(2, saves);
    await untilDraft(mira, take, "ready");
    // That was the answer for the thread too.
    await say(mira, thread, "Now you");
    expect((await line.begin()).begin.own).toBe(true);
  });

  it("ends on the device when its person discards the recording", async () => {
    const it = await desk();
    const { mira, take, line, workspaceId } = it;
    await teach(it);
    const { turnId, say: tell } = await draftOn(it);
    await mira.ask(api.recordings.discard, take, null);
    expect(await line.next("stop")).toEqual({ type: "stop", turnId });
    tell(2, saves);
    await vi.waitFor(async () => expect(await leftOf(workspaceId)).toEqual([]));
    expect((await mira.call(api.recordings.read, take, null)).status).toBe(404);
  });
});

it.each(Object.entries(macDesks))(
  "is written by %s beside a turn of the same thread, which goes on, and both count",
  { timeout: 120_000 },
  async (harness, open) => {
    const drafted = Promise.withResolvers<void>();
    const it = await open(
      [
        {
          acts: [{ search: "a" }],
          until: drafted.promise,
          tokens: { input: 1000, output: 1 },
        },
        {
          acts: [{ tool: "save_draft", input: savedDraft }],
          tokens: { input: 200, cacheRead: 40, output: 20 },
        },
        { text: "Done.", tokens: { input: 3, output: 300 } },
      ],
      { origin, settings: { env: { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-dummy" } } },
    );
    const { mira, workspaceId, agentId } = it;
    const computer = await controlServer();
    await giveComputer({ workspaceId, agentId, userId: mira.id }, computer.port);
    const { target } = await it.newThread();
    await it.ask(target);
    await vi.waitFor(() => expect(it.api.asked).toHaveLength(1), { timeout: 30_000 });
    const take = { ...target, recordingId: randomUUID() };
    await teach({ owner: mira, computer, take });
    expect(await untilDraft(mira, take, "ready")).toMatchObject({ name: "send-order" });
    expect((await read(mira, target)).run.status).toBe("running");
    drafted.resolve();
    await untilAnswer(it, target, "Done.");
    expect(it.begun.map(({ own }) => own)).toEqual([true, false]);
    expect(it.api.asked).toHaveLength(3);
    expect(await leftOf(workspaceId)).toEqual([]);
    // One row for the turn of the thread and one for the draft.
    await vi.waitFor(async () => {
      const rows = await unrestricted((tx) => tx.planUsage.findMany({ where: { workspaceId } }));
      expect(rows.map(({ total }) => Number(total)).toSorted((a, b) => a - b)).toEqual([260, 1304]);
    }, 20_000);
    const { rows } = await mira.ask(endpoints.planUsage, { workspaceId }, { period: "7d" });
    expect(rows).toMatchObject([{ harness, input: 1203, cacheRead: 40, output: 321 }]);
  },
);
