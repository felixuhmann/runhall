import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { DeviceHarness, FromDevice, TurnBegin } from "@company/shared";
import { expect, it, onTestFinished, vi } from "vite-plus/test";
import { failed, HarnessFailure } from "../harnesses/harness.ts";
import type { HarnessTurn } from "../harnesses/harness.ts";
import { createMasker } from "../masking/masker.ts";
import { openTurns } from "./turns.ts";

const begin: TurnBegin = {
  conversationId: randomUUID(),
  harness: "scripted",
  model: "works",
  instructions: "",
  prompt: [],
  pictures: [],
  tools: [],
  own: true,
  resume: null,
};
const LOGIN = "the-login-of-this-computer";
const host = { masker: createMasker(() => [LOGIN]), platform: "macos" } as const;
const step = (text: string, ...callIds: Array<string>) => ({
  text,
  calls: callIds.map((callId) => ({
    callId,
    of: "runhall" as const,
    tool: "search_pages",
    input: {},
  })),
  tokens: { input: null, output: null },
  isLast: callIds.length === 0,
  session: null,
});

const parts = (sent: Array<FromDevice>) =>
  sent.flatMap((message) => (message.type === "part" ? [[message.number, message.part]] : []));

const report = () => Promise.resolve({ state: "missing" as const, harness: "scripted" as const });

/** A runner with one turn, and what goes over its connection. */
async function desk(work: (io: HarnessTurn) => Promise<void>) {
  const slept = vi.fn();
  const stayAwake = vi.fn(() => slept);
  const run = vi.fn((_: TurnBegin, io: HarnessTurn) => work(io));
  const turns = openTurns([{ name: "scripted", report, run }], {
    ...host,
    say: vi.fn(),
    stayAwake,
  });
  const line = async () => {
    const sent: Array<FromDevice> = [];
    await turns.connected((message) => {
      sent.push(message);
    });
    return sent;
  };
  const turnId = randomUUID();
  const sent = await line();
  turns.take({ type: "begin", turnId, begin });
  const ack = (number: number) => {
    turns.take({ type: "ack", turnId, number });
  };
  const result = (number: number, callId: string, output: string) => {
    turns.take({ type: "result", turnId, number, result: { callId, output, picture: null } });
  };
  return { turns, turnId, run, sent, line, ack, result, stayAwake, slept };
}

it("starts only once Runhall has heard that it has the turn, and only once", async () => {
  const { turns, turnId, run, sent, ack } = await desk(() => Promise.resolve());
  expect(parts(sent)).toEqual([[1, { kind: "begun" }]]);
  expect(run).not.toHaveBeenCalled();
  turns.take({ type: "begin", turnId, begin });
  ack(1);
  ack(1);
  expect(run).toHaveBeenCalledTimes(1);
});

it("gives a result to a call that asks before or after it, each only once", async () => {
  const heard: Array<unknown> = [];
  const { sent, ack, result } = await desk(async (io) => {
    // Some harnesses run a call before they show the step that made it.
    const early = io.result("a");
    io.step(step("", "a", "b"));
    heard.push((await early).output, (await io.result("b")).output);
    io.step(step("Done."));
  });
  ack(1);
  result(2, "b", "second");
  result(2, "b", "again");
  expect(heard).toEqual([]);
  // Of two that crossed, the older one says nothing new.
  result(3, "a", "first");
  await vi.waitFor(() => {
    expect(heard).toEqual(["first", "second"]);
  });
  await vi.waitFor(() => {
    expect(parts(sent).at(-1)).toEqual([3, { kind: "step", ...step("Done.") }]);
  });
});

const question = (stamp: () => string | null) => ({
  callId: "a",
  input: { file_path: "a.txt" },
  folder: "/work",
  isElsewhere: false,
  stamp: () => Promise.resolve(stamp()),
});

it("asks again about the next call with the same ID", async () => {
  const heard: Array<unknown> = [];
  const { turns, turnId, sent, ack } = await desk(async (io) => {
    for (const now of ["one", "two"]) {
      heard.push((await io.mayRun(question(() => now))).isAllowed);
    }
    io.step(step("Done."));
  });
  const answer = (number: number, isAllowed: boolean) => {
    const result = { callId: "a", isAllowed, message: "" };
    turns.take({ type: "result", turnId, number, result });
  };
  ack(1);
  await vi.waitFor(() => {
    expect(parts(sent).at(-1)).toMatchObject([2, { kind: "asks", stamp: "one" }]);
  });
  answer(2, true);
  await vi.waitFor(() => {
    expect(parts(sent).at(-1)).toMatchObject([3, { kind: "asks", stamp: "two" }]);
  });
  expect(heard).toEqual([true]);
  answer(3, false);
  await vi.waitFor(() => {
    expect(heard).toEqual([true, false]);
  });
});

it("runs nothing on a file that changed while someone decided", async () => {
  const stamps = ["one", "two"];
  const heard = vi.fn();
  const { turns, turnId, sent, ack } = await desk(async (io) => {
    heard(await io.mayRun(question(() => stamps.shift() ?? null)));
    io.step(step("Done."));
  });
  ack(1);
  await vi.waitFor(() => {
    expect(parts(sent).at(-1)).toMatchObject([2, { kind: "asks", stamp: "one", folder: null }]);
  });
  const result = { callId: "a", isAllowed: true, message: "" };
  turns.take({ type: "result", turnId, number: 1, result });
  const message = "The file changed at this moment. Nothing was done.";
  await vi.waitFor(() => {
    expect(parts(sent)[2]).toEqual([
      3,
      { kind: "did", callId: "a", status: "not_run", text: message },
    ]);
  });
  expect(heard).toHaveBeenCalledWith({ isAllowed: false, message });
});

it("masks every word of a harness that masks nothing itself", async () => {
  const { sent, ack } = await desk(async (io) => {
    io.draft(`I found ${LOGIN} there`);
    await sleep(450);
    const place = { folder: "/work/" + LOGIN, isElsewhere: true };
    const asked = io.mayRun({ ...question(() => null), ...place });
    await sleep(1);
    io.did({ callId: "a", status: "done", text: "It says " + LOGIN });
    io.step({
      ...step("Found " + LOGIN),
      calls: [
        { callId: "b", of: "runhall", tool: "write_page", input: { text: LOGIN } },
        { callId: "c", of: "harness", tool: "Bash", input: { command: "echo " + LOGIN } },
      ],
    });
    await asked.catch(() => undefined);
  });
  ack(1);
  await vi.waitFor(() => {
    const kinds = sent.flatMap((it) => (it.type === "part" ? [it.part.kind] : []));
    expect(kinds).toEqual(["begun", "asks", "did", "step"]);
  });
  expect(JSON.stringify(sent)).not.toContain(LOGIN);
  expect(JSON.stringify(sent).match(/\[masked\]/gu)).toHaveLength(6);
});

it("says again what Runhall has not confirmed, over the next connection", async () => {
  const { turns, turnId, line, ack, result } = await desk(async (io) => {
    io.step(step("Look.", "a"));
    await io.result("a");
    io.step(step("Done."));
  });
  ack(1);
  turns.disconnected();
  result(1, "a", "Nothing");
  const next = await line();
  expect(next[0]).toEqual({ type: "resume", turns: [{ turnId, heard: 1 }] });
  await vi.waitFor(() => {
    expect(parts(next).map(([number]) => number)).toEqual([2, 3]);
  });
  ack(2);
  turns.disconnected();
  expect(parts(await line()).map(([number]) => number)).toEqual([3]);
});

it("ends the work and the waiting calls when Runhall stops the turn", async () => {
  const ended = vi.fn();
  const { turns, turnId, sent, line, ack, stayAwake, slept } = await desk(async (io) => {
    io.step(step("", "a"));
    await io.result("a").catch(ended);
    expect(io.signal.aborted).toBe(true);
    io.step(step("Too late."));
    await expect(io.result("b")).rejects.toThrow("over");
  });
  expect([stayAwake.mock.calls.length, slept.mock.calls.length]).toEqual([1, 0]);
  ack(1);
  turns.take({ type: "stop", turnId });
  await vi.waitFor(() => {
    expect(ended).toHaveBeenCalledTimes(1);
  });
  expect(slept).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(sent)).not.toContain("Too late.");
  turns.disconnected();
  expect((await line())[0]).toEqual({ type: "resume", turns: [] });
});

it.each([
  ["what a harness knows", () => Promise.reject(failed("too_long", "")), "too_long"],
  ["any other error", () => Promise.reject(new Error("Broken")), "retry"],
  ["an end without a last step", () => Promise.resolve(), "retry"],
])("tells Runhall about %s", async (_, work, reason) => {
  const { sent, ack, slept } = await desk(work);
  ack(1);
  await vi.waitFor(() => {
    expect(parts(sent).at(-1)).toEqual([2, { kind: "failed", reason }]);
  });
  expect(slept).toHaveBeenCalledTimes(1);
});

it("fails a step that is too large to send", async () => {
  const { sent, ack } = await desk((io) => {
    io.step(step("語".repeat(500_001)));
    return Promise.resolve();
  });
  ack(1);
  await vi.waitFor(() => {
    expect(parts(sent).at(-1)).toEqual([2, { kind: "failed", reason: "failed" }]);
  });
});

it("lets go of a turn once nobody has heard from Runhall for a minute", async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const ended = vi.fn();
  const { turns, line, ack, slept } = await desk(async (io) => {
    io.step(step("", "a"));
    await io.result("a").catch(ended);
  });
  ack(1);
  turns.disconnected();
  await vi.advanceTimersByTimeAsync(55_000);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(ended).toHaveBeenCalledTimes(1);
  expect(slept).toHaveBeenCalledTimes(1);
  expect((await line())[0]).toEqual({ type: "resume", turns: [] });
});

it("keeps a turn as long as Runhall says anything", async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const ended = vi.fn();
  const { turns, ack } = await desk(async (io) => {
    io.step(step("", "a"));
    await io.result("a").catch(ended);
  });
  ack(1);
  for (let ping = 0; ping < 12; ping += 1) {
    await vi.advanceTimersByTimeAsync(10_000);
    turns.heard();
  }
  expect(ended).not.toHaveBeenCalled();
});

it("starts nothing that was on its way while the computer slept", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { turns, run, ack } = await desk(() => Promise.resolve());
  // No timer ran meanwhile.
  vi.setSystemTime(Date.now() + 61_000);
  turns.heard();
  ack(1);
  expect(run).not.toHaveBeenCalled();
});

it("says at once that a plan is used up, and still what became of the calls", async () => {
  const refusal = { reason: "extra_usage", resetsAt: null } as const;
  const { sent, ack } = await desk((io) => {
    const failure = new HarnessFailure({ kind: "refused", ...refusal, isOver: true }, "Used up");
    io.refused(failure);
    io.refused(failure);
    io.did({ callId: "a", status: "done", text: "Two files" });
    return Promise.reject(failure);
  });
  ack(1);
  await vi.waitFor(() => {
    expect(parts(sent).slice(1)).toEqual([
      [2, { kind: "refused", ...refusal, isOver: false }],
      [3, { kind: "did", callId: "a", status: "done", text: "Two files" }],
      [4, { kind: "refused", ...refusal, isOver: true }],
    ]);
  });
});

const used = (input: number) => [
  { model: "works", input, cacheRead: 0, cacheWrite: 0, cacheWriteHour: 0, output: 1 },
];
const usages = (sent: Array<FromDevice>) =>
  sent.flatMap((message) => (message.type === "usage" ? [message.models] : []));

it("says again what a turn used over the next connection, also when it was given up", async () => {
  let io: HarnessTurn | undefined;
  const { turns, turnId, sent, line, ack } = await desk((its) => {
    io = its;
    its.usage(used(1));
    return Promise.withResolvers<never>().promise;
  });
  ack(1);
  expect(usages(sent)).toEqual([used(1)]);
  turns.disconnected();
  io?.usage(used(2));
  expect(usages(await line())).toEqual([used(2)]);
  turns.disconnected();
  vi.useFakeTimers({ now: Date.now() + 90_000 });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  // Runhall has given the turn up by now, and it still cost that.
  const third = await line();
  expect(third).toContainEqual({ type: "resume", turns: [] });
  expect(usages(third)).toEqual([used(2)]);
  expect(usages(await line())).toEqual([]);
  // The harness can say it only once it was stopped.
  turns.take({ type: "stop", turnId });
  io?.usage(used(3));
  expect(usages(await line())).toEqual([used(3)]);
});

it("sends only the report that began last, also when an older one ends after it", async () => {
  const readings = [Promise.withResolvers<string>(), Promise.withResolvers<string>()] as const;
  const read = vi.fn(async (): Promise<DeviceHarness> => {
    const version = await readings[read.mock.calls.length === 1 ? 0 : 1].promise;
    return { state: "outdated", harness: "scripted", version, needs: "3" };
  });
  const turns = openTurns([{ name: "scripted", report: read, run: vi.fn() }], {
    ...host,
    say: vi.fn(),
    stayAwake: () => vi.fn(),
  });
  const sent: Array<FromDevice> = [];
  const older = turns.connected((message) => {
    sent.push(message);
  });
  const newer = turns.report();
  readings[1].resolve("newer");
  await newer;
  readings[0].resolve("older");
  await older;
  turns.end();
  expect(sent.filter(({ type }) => type === "report")).toMatchObject([
    { harnesses: [{ version: "newer" }] },
  ]);
});

it("offers the other coding tools when it cannot look at one, and looks again later", async () => {
  const say = vi.fn();
  const read = vi.fn(report).mockRejectedValueOnce(new Error("Its file is broken"));
  const turns = openTurns(
    [
      { name: "codex", report: read, run: vi.fn() },
      { name: "scripted", report, run: vi.fn() },
    ],
    { ...host, say, stayAwake: () => vi.fn() },
  );
  onTestFinished(turns.end);
  const sent: Array<FromDevice> = [];
  await turns.connected((message) => {
    sent.push(message);
  });
  const missing = await report();
  expect(sent.at(-1)).toEqual({ type: "report", harnesses: [missing] });
  expect(say).toHaveBeenCalledWith("Runhall could not look at codex. Its file is broken");
  await turns.report();
  expect(sent.at(-1)).toEqual({ type: "report", harnesses: [missing, missing] });
});
