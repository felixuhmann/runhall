import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeAll, expect, it } from "vite-plus/test";
import { lookBack } from "../src/services/look-back.ts";
import { createRuntime } from "../src/services/runtime.ts";
import { claudeDesk } from "./mac-desk.ts";
import { bareDesk, listen, stepOf } from "./devices.ts";
import { options, read, say, untilRun, work } from "./harness.ts";

// Turns in which the harness has no tools of its own.
const { origin } = await listen();
// Nothing looks back by itself here.
const limits = { steps: 2, lookBackSteps: 1, quiet: 120_000 };
beforeAll(async () => {
  await work({ limits });
});

it("gives Claude no tools for the last step before a pause", { timeout: 60_000 }, async () => {
  const { mira, api, begun, newThread, ask } = await claudeDesk(
    [
      { calls: [["mcp__runhall__tasks", { action: "list" }]] },
      { text: "I look.", calls: [["Read", { file_path: "offer.txt" }]] },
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
  expect(api.asked[1]?.tools ?? []).toEqual([]);
  expect(JSON.stringify(api.asked)).not.toContain("ten zebras");
  expect((await read(mira, target)).run.reason).toBe("too_many_steps");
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
