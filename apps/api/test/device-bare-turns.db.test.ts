import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { createRuntime } from "../src/app/create-runtime.ts";
import { lookBack } from "../src/modules/learning/look-back.service.ts";
import { bareDesk, listen, stepOf } from "./devices.ts";
import { options, read, say, stop, stored, unrestricted, untilRun, work } from "./harness.ts";
import { lessonsIn } from "./learning-harness.ts";
import { macDesks } from "./mac-desk.ts";
import { unique } from "./skill-harness.ts";

// Turns in which the harness has no tools of its own.
const { origin } = await listen();
// Nothing looks back by itself here.
const limits = { steps: 2, lookBackSteps: 1, quiet: 120_000 };
beforeAll(async () => {
  await work({ limits });
});

describe.each(Object.entries(macDesks))("%s", { timeout: 60_000 }, (_, desk) => {
  it("gets no tools for the last step before a pause", async () => {
    const { mira, api, begun, newThread, ask } = await desk(
      [
        { acts: [{ tool: "tasks", input: { action: "list" } }] },
        { text: "I look.", acts: [{ read: "offer.txt" }] },
      ],
      { origin },
    );
    const { target, folder } = await newThread();
    await writeFile(resolve(folder, "offer.txt"), "ten zebras");
    await ask(target);
    await untilRun(mira, target, "paused");
    expect(begun.map(({ own, tools }) => [own, tools.length > 0])).toEqual([
      [true, true],
      [false, false],
    ]);
    expect(JSON.stringify(api.asked)).not.toContain("ten zebras");
    expect((await read(mira, target)).run.reason).toBe("too_many_steps");
  });

  it("looks back in a session of its own, and learns there", async () => {
    const skill = unique();
    const lesson = {
      name: skill,
      description: `Writes the ${skill}`,
      body: "Sort by date.",
      reason: "Asked to save it",
    };
    const { mira, workspaceId, api, begun, newThread, ask } = await desk(
      [{ text: "Costs fell." }, { acts: [{ tool: "create_skill", input: lesson }] }],
      { origin },
    );
    const { target } = await newThread();
    await ask(target);
    const { run } = await untilRun(mira, target, "complete");
    await lookBack(
      createRuntime({ ...options, limits }),
      { ...target, runId: run.id, attempt: 1 },
      new AbortController().signal,
    );
    expect(lessonsIn((await read(mira, target)).events)).toMatchObject([{ name: skill }]);
    expect(begun.map(({ own, resume }) => [own, resume])).toEqual([
      [true, null],
      [false, null],
    ]);
    expect(api.asked).toHaveLength(2);
    expect((await stored(workspaceId)).usage).toEqual([]);
  });
});

it("lets the turn before the last step ask nothing more", async () => {
  const { mira, line, ask } = await bareDesk(origin);
  const target = await ask("Look");
  const call = { callId: "a", tool: "tasks", input: { action: "list" } };
  (await line.begin()).say(2, stepOf("", call));
  const last = await line.begin();
  expect([last.begin.own, last.begin.tools]).toEqual([false, []]);
  // With its result, the harness would go on there with all its tools.
  expect(line.heard.filter(({ type }) => type === "result")).toEqual([]);
  last.say(2, stepOf("That is all."));
  await untilRun(mira, target, "paused");
});

it("lets go of a stopped turn that still has to close before the last step", async () => {
  const { mira, workspaceId, line, ask } = await bareDesk(origin);
  line.busy.isBusy = true;
  const target = await ask("Look");
  const call = { callId: "a", tool: "tasks", input: { action: "list" } };
  (await line.begin()).say(2, stepOf("", call));
  await vi.waitFor(() => expect(JSON.stringify(line.heard)).toContain("isClosing"));
  await stop(mira, target);
  // The worker removes the turn once it has nothing more to do with the run.
  await vi.waitFor(
    async () =>
      expect(await unrestricted((tx) => tx.turn.count({ where: { workspaceId } }))).toBe(0),
    5000,
  );
});

it("forgets a look back without its worker once the person writes again", async () => {
  const { mira, line, device, ask } = await bareDesk(origin);
  const target = await ask("First");
  (await line.begin()).say(2, stepOf("Done."));
  const { run } = await untilRun(mira, target, "complete");
  const leaving = new AbortController();
  const looking = lookBack(
    createRuntime({ ...options, limits }),
    { ...target, runId: run.id, attempt: 1 },
    leaving.signal,
  );
  // The computer went away before it could begin.
  const { turnId, begin } = await line.next("begin");
  expect(begin.own).toBe(false);
  leaving.abort();
  await looking;
  await line.hangUp();
  await say(mira, target, "Second");
  const back = await device.dial();
  const next = await back.begin();
  expect([next.begin.own, next.turnId === turnId]).toEqual([true, false]);
  next.say(2, stepOf("Done again."));
  await untilRun(mira, target, "complete");
  expect(back.heard.filter(({ type }) => type === "begin")).toEqual([]);
});
