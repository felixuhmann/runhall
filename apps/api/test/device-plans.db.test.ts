import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { bareDesk, heardSecondsAgo, listen, stepOf } from "./devices.ts";
import { read, say, stop, untilRun, work } from "./harness.ts";
import type { Target } from "./harness.ts";

const { origin } = await listen({ limits: { report: 60_000 } });

beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } });
});

type Desk = Awaited<ReturnType<typeof bareDesk>>;
const begunOn = ({ line }: Desk) => line.heard.filter(({ type }) => type === "begin");
const rowOf = async ({ mira, workspaceId, agentId }: Desk, { conversationId }: Target) => {
  const place = { agentId, place: "active" as const, after: null };
  const { conversations } = await mira.ask(endpoints.conversations, { workspaceId }, place);
  return conversations.find(({ id }) => id === conversationId);
};

it("lets an answer stand that was paid as extra usage, and asks before the next one", async () => {
  const it = await bareDesk(origin);
  const { mira, line, ask } = it;
  const target = await ask("How are the costs?");
  const refused = { kind: "refused" as const, reason: "extra_usage" as const, resetsAt: null };
  const { say: tell } = await line.begin();
  tell(2, { ...refused, isOver: false });
  tell(3, stepOf("They fell."));
  const { events } = await untilRun(mira, target, "complete");
  expect(events.at(-1)).toMatchObject({ kind: "step", text: "They fell." });
  await say(mira, target, "And now?");
  const { run } = await untilRun(mira, target, "paused");
  expect(run.reason).toMatchObject({ kind: "plan_failed", because: "extra_usage" });
  expect(begunOn(it)).toEqual([]);
});

it.each(["limit", "extra_usage"] as const)(
  "pauses when the coding tool did not finish its answer before this: %s",
  async (reason) => {
    const it = await bareDesk(origin);
    const target = await it.ask("How are the costs?");
    const { say: tell } = await it.line.begin();
    tell(2, { kind: "refused", reason, resetsAt: null, isOver: false });
    tell(3, { ...stepOf("I look them up."), isLast: false });
    tell(4, { kind: "refused", reason, resetsAt: null, isOver: true });
    const { run } = await untilRun(it.mira, target, "paused");
    expect(run.reason).toMatchObject({ kind: "plan_failed", because: reason });
  },
);

it("names the coding tool that was signed out, not the one chosen since", async () => {
  const it = await bareDesk(origin);
  const { mira, workspaceId, deviceId, line, ask } = it;
  const target = await ask("Begin");
  const { say: tell } = await line.begin();
  const models = [{ name: "newer", title: "Newer", contextWindow: null }];
  line.send({
    type: "report",
    harnesses: [
      { harness: "codex", state: "ready", pays: "plan", plan: null, limits: null, models },
    ],
  });
  await vi.waitFor(async () => {
    const { devices } = await mira.ask(api.models.listChoices, { workspaceId }, null);
    expect(JSON.stringify(devices)).toContain("newer");
  });
  await say(mira, target, "Use this one", undefined, {
    deviceId,
    harness: "codex",
    model: "newer",
  });
  tell(2, { kind: "refused", reason: "signed_out", resetsAt: null, isOver: true });
  const { run } = await untilRun(mira, target, "paused");
  expect(run.reason).toMatchObject({ because: "signed_out", harness: "scripted" });
});

describe("a thread whose tasks wait for its computer", () => {
  it("says so in the list once none of them works", { timeout: 60_000 }, async () => {
    const it = await bareDesk(origin);
    const { mira, workspaceId, deviceId, line, ask } = it;
    const target = await ask("Plan");
    const caller = await line.begin();
    const tasks = ["May", "June"].map((title) => ({ title, task: "Look at " + title }));
    const callId = randomUUID();
    caller.say(2, stepOf("", { callId, tool: "delegate", input: { tasks } }));
    await line.next("result");
    caller.say(3, stepOf("I wait."));
    await untilRun(mira, target, "complete");
    await line.begin();
    await line.begin();
    expect(await rowOf(it, target)).toMatchObject({ status: "running", waitsForDevice: false });
    await line.hangUp();
    await heardSecondsAgo(deviceId, 61);
    await vi.waitFor(
      async () => expect(await rowOf(it, target)).toMatchObject({ waitsForDevice: true }),
      { timeout: 30_000 },
    );
    const [may] = (await read(mira, target)).tasks;
    await stop(mira, { workspaceId, conversationId: may?.conversationId ?? "" });
    expect(await rowOf(it, target)).toMatchObject({ waitsForDevice: true });
  });
});
