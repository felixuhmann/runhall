import { setTimeout as sleep } from "node:timers/promises";
import type { MacCall } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { bareDesk, listen, stepOf } from "./devices.ts";
import { read, say, stop, unrestricted, untilRun, work } from "./harness.ts";
import type { Target } from "./harness.ts";

// Messages that a person writes while a turn is under way on their computer. The test is the computer.
const { origin } = await listen();
beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } });
});

type Desk = Awaited<ReturnType<typeof bareDesk>>;
const search = (callId: string) => ({ callId, tool: "search_pages", input: { query: callId } });
const command: MacCall = {
  tool: "Bash",
  input: { command: "sleep 60" },
  platform: "macos",
  isMasked: false,
  isCut: false,
};
const onMac = (callId: string) => ({ callId, tool: "mac", input: command });
const slept = (callId: string) => ({
  kind: "did" as const,
  callId,
  status: "done" as const,
  text: "Slept",
});

const waitingOn = ({ line }: Desk) =>
  line.heard.filter(({ type }) => type === "begin" || type === "result");
/** What the model is asked, in order: the words of the person, its own, and each call with its result. */
const historyOf = ({ prompt }: { prompt: Array<unknown> }) =>
  JSON.stringify(prompt)
    .match(/First|Hurry|Red\.|Done\.|"tool-(?:call|result)".*?"toolCallId":"\w+"/gu)
    ?.map((it) => it.replace(/"tool-(\w+)".*"toolCallId":"(\w+)"/u, "$1 $2"));
const untilKind = ({ mira }: Desk, target: Target, kind: string) =>
  vi.waitFor(async () => {
    const { events } = await read(mira, target);
    expect(events.map((event) => event.kind)).toContain(kind);
  });

describe.concurrent("a message while the agent works on a computer", () => {
  it("ends the turn at the end of a call, whose result goes down only with it", async () => {
    const it = await bareDesk(origin);
    const { mira, line, ask } = it;
    const target = await ask("First");
    const one = await line.begin();
    await say(mira, target, "Hurry");
    one.say(2, stepOf("", search("a")));
    const two = await line.begin();
    expect(historyOf(two.begin)).toEqual(["First", "call a", "result a", "Hurry"]);
    expect(two.begin.resume).toBeNull();
    // Without a message the turn goes on.
    two.say(2, stepOf("", search("b")));
    await expect(line.next("result")).resolves.toMatchObject({ result: { callId: "b" } });
    two.say(3, stepOf("Done."));
    await untilRun(mira, target, "complete");
    expect(waitingOn(it)).toEqual([]);
  });

  it("waits for a command that runs, and neither loses nor repeats a call", async () => {
    const it = await bareDesk(origin);
    const { mira, line, ask } = it;
    const target = await ask("First");
    const one = await line.begin();
    one.say(2, stepOf("", onMac("a"), search("b"), onMac("c")));
    // The harness may make its calls one after the other.
    await expect(line.next("result")).resolves.toMatchObject({ result: { callId: "b" } });
    await say(mira, target, "Hurry");
    one.say(3, slept("a"));
    await sleep(1500);
    expect(waitingOn(it)).toEqual([]);
    one.say(4, slept("c"));
    const two = await line.begin();
    const calls = ["call a", "call b", "call c", "result a", "result b", "result c"];
    expect(historyOf(two.begin)?.toSorted()).toEqual([...calls, "First", "Hurry"].toSorted());
    expect(historyOf(two.begin)?.at(-1)).toBe("Hurry");
    two.say(2, stepOf("Done."));
    await untilRun(mira, target, "complete");
    expect(waitingOn(it)).toEqual([]);
  });

  it("is read in the next turn, whichever comes first at the end of one", async () => {
    const it = await bareDesk(origin);
    const { mira, line, ask } = it;
    for (const delay of [-60, -20, 0, 20, 60, 200]) {
      const target = await ask("First");
      const one = await line.begin();
      await Promise.all([
        sleep(Math.max(0, delay)).then(() => say(mira, target, "Hurry")),
        sleep(Math.max(0, -delay)).then(() => {
          one.say(2, stepOf("Red."));
        }),
      ]);
      const next = await line.begin();
      expect(historyOf(next.begin)).toEqual(["First", "Red.", "Hurry"]);
      next.say(2, stepOf("Done."));
      await untilRun(mira, target, "complete");
      line.heard.splice(0);
    }
  });

  it("is read at once when it comes while the turn closes for another one", async () => {
    const it = await bareDesk(origin);
    const { mira, line, ask } = it;
    line.busy.isBusy = true;
    const target = await ask("First");
    const one = await line.begin();
    await say(mira, target, "Hurry");
    one.say(2, stepOf("", search("a")));
    await vi.waitFor(() => expect(JSON.stringify(line.heard)).toContain("isClosing"));
    await say(mira, target, "Hurry");
    one.say(3, { kind: "failed", reason: "retry" });
    const two = await line.begin();
    expect(historyOf(two.begin)).toEqual(["First", "call a", "result a", "Hurry", "Hurry"]);
    two.say(2, stepOf("Done."));
    await untilRun(mira, target, "complete");
  });

  it("does not reach a turn that Stop has ended", async () => {
    const it = await bareDesk(origin);
    const { mira, line, ask } = it;
    const target = await ask("First");
    const { turnId } = await line.begin();
    await stop(mira, target);
    await say(mira, target, "Hurry");
    await expect(line.next("stop")).resolves.toMatchObject({ turnId });
    const next = await line.begin();
    expect(historyOf(next.begin)).toEqual(["First", "Hurry"]);
    expect(waitingOn(it)).toEqual([]);
  });

  it("begins nothing on a plan that costs extra", async () => {
    const it = await bareDesk(origin);
    const { mira, workspaceId, line, ask } = it;
    const target = await ask("First");
    const { turnId, say: tell } = await line.begin();
    const refusal = { kind: "refused" as const, reason: "extra_usage" as const, resetsAt: null };
    tell(2, stepOf("", onMac("a")));
    await untilKind(it, target, "step");
    await say(mira, target, "Hurry");
    tell(3, { ...refusal, isOver: false });
    tell(4, slept("a"));
    await vi.waitFor(async () => {
      const parts = await unrestricted((tx) =>
        tx.turnPart.count({ where: { workspaceId, turnId, direction: "up" } }),
      );
      expect([0, 4]).toContain(parts);
    });
    const { run } = await untilRun(mira, target, "paused");
    expect(run.reason).toMatchObject({ because: "extra_usage" });
    await sleep(1500);
    expect(waitingOn(it)).toEqual([]);
  });
});
