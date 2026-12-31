import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
  bareDevice,
  heardSecondsAgo,
  listen,
  stepOf,
  untilOffered,
  untilOnline,
  untilWaits,
} from "./devices.ts";
import { outcome, problem, read, untilRun, work } from "./harness.ts";
import {
  comeDue,
  FRIDAY,
  office,
  PLAIN,
  routineOf,
  save,
  tell,
  untilLast,
  untilRuns,
} from "./routines.ts";

beforeAll(async () => {
  await work();
});

/** Mira’s MacBook, and a routine that Mira asked for in a thread on it. */
async function desk() {
  const at = await office();
  const { mira, workspaceId, agentId } = at;
  const { origin } = await listen();
  const device = await bareDevice(mira, workspaceId, { origin, model: "bare" });
  const line = await device.dial();
  await untilOffered(mira, workspaceId);
  const { requestId: deviceId } = device;
  const thread = { workspaceId, conversationId: randomUUID() };
  await mira.ask(endpoints.ask, thread, {
    agentId,
    shared: false,
    question: "Look at the projects each Friday.",
    files: [],
    skills: [],
    model: { deviceId, harness: "scripted", model: "bare" },
  });
  const { name: tool, input } = save({ name: "Weekly", instruction: PLAIN, when: [FRIDAY] });
  const { say } = await line.begin();
  say(2, stepOf("", { callId: "a", tool, input }));
  await line.next("result");
  say(3, stepOf("Every Friday."));
  await untilRun(mira, thread, "complete");
  const [routine] = await mira.ask(endpoints.agentRoutines, at.agentOf(), null);
  const leave = async (from: Awaited<ReturnType<typeof device.dial>>) => {
    await from.hangUp();
    await heardSecondsAgo(deviceId, 61);
  };
  return { ...at, deviceId, device, line, leave, id: routine?.id ?? "" };
}

describe.concurrent("a routine that someone asks for on their own computer", () => {
  it("waits for that computer, names it only to them, and runs there once it is back", async () => {
    const at = await desk();
    const { mira, jay, id, workspaceId } = at;
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({
      isShared: false,
      computer: { name: "Sam’s MacBook" },
    });
    await at.leave(at.line);
    await comeDue(id);
    const run = await untilLast(mira, at, id, "waits");
    expect(run).toMatchObject({ computer: "Sam’s MacBook", reason: null });
    await untilWaits(mira, run);

    await expect(jay.ask(endpoints.agentRoutines, at.agentOf(), null)).resolves.toEqual([]);
    const inbox = await jay.ask(endpoints.inbox, { workspaceId }, null);
    expect(inbox).toMatchObject({ waiting: [], news: [], routines: [] });

    const back = await at.device.dial();
    const { begin, say } = await back.begin();
    expect(JSON.stringify(begin.prompt)).toContain("This is a run of your routine");
    say(2, stepOf("Nothing is late."));
    await expect(untilLast(mira, at, id, "done")).resolves.toMatchObject({
      id: run.id,
      computer: null,
    });
    const { events } = await read(mira, run);
    expect(events.at(-1)).toMatchObject({ kind: "step", text: "Nothing is late." });
  });

  it("misses a run whose computer stays away until the next time, and says so once", async () => {
    const at = await desk();
    const { mira, id, workspaceId } = at;
    await at.leave(at.line);
    await comeDue(id, new Date(Date.now() - 2 * 60 * 60_000));
    const old = await untilLast(mira, at, id, "waits");
    await comeDue(id);
    await untilRuns(mira, at, id, ["waits", "missed"]);
    const { runs } = await routineOf(mira, at, id);
    expect(runs[1]).toMatchObject({ id: old.id, computer: "Sam’s MacBook" });
    const { routines } = await mira.ask(endpoints.inbox, { workspaceId }, null);
    expect(routines).toMatchObject([
      {
        routine: { id },
        items: [{ kind: "missed", conversationId: old.conversationId, computer: "Sam’s MacBook" }],
      },
    ]);
    // Only the newer one runs when it comes back.
    const back = await at.device.dial();
    await untilOnline(mira, workspaceId, at.deviceId);
    (await back.begin()).say(2, stepOf("Nothing is late."));
    await untilRuns(mira, at, id, ["done", "missed"]);
    expect(back.heard.filter(({ type }) => type === "begin")).toEqual([]);
  });

  it("goes to the workspace when they say so", async () => {
    const at = await desk();
    const { mira, id } = at;
    await tell(mira, at, [save({ routineId: id, name: "Renamed" })]);
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({
      name: "Renamed",
      computer: { name: "Sam’s MacBook" },
    });
    await tell(mira, at, [save({ routineId: id, where: "workspace" })]);
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({ computer: null });
    await comeDue(id);
    await untilLast(mira, at, id, "done");

    const [refused] = await tell(mira, at, [save({ routineId: id, where: "this_computer" })]);
    expect(refused).toMatchObject({ routine: null });
    expect(refused?.text).toContain("does not run on a computer of this person");
  });

  it("never shows others that computer or its plan, also when someone wants it for everyone", async () => {
    const at = await desk();
    const { mira, jay, id, workspaceId, deviceId } = at;
    await mira.ask(endpoints.disconnectDevice, { workspaceId, deviceId }, null);
    await comeDue(id);
    await untilLast(mira, at, id, "failed");
    const [refused] = await tell(mira, at, [save({ routineId: id, who: "everyone" })]);
    expect(refused).toMatchObject({ routine: null });
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({ isShared: false });
    await expect(
      outcome(jay.call(endpoints.routine, { workspaceId, routineId: id }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
  });

  it("fails and says why once that computer is disconnected, and costs the workspace nothing", async () => {
    const at = await desk();
    const { mira, id, workspaceId, deviceId } = at;
    await mira.ask(endpoints.disconnectDevice, { workspaceId, deviceId }, null);
    await expect(routineOf(mira, at, id)).resolves.toMatchObject({ computer: { name: null } });
    await comeDue(id);
    await expect(untilLast(mira, at, id, "failed")).resolves.toMatchObject({
      reason: "model_removed",
    });
  });
});
