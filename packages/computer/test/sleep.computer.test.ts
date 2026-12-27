import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, vi } from "vite-plus/test";
import { status } from "../src/contract.ts";
import { test } from "./harness.ts";

describe.concurrent("sleep", () => {
  test("status shows time toward sleep and never resets it", async ({ createComputer }) => {
    const computer = await createComputer();
    const idle = async () =>
      status.parse(await (await computer.call("GET", "/status")).json()).idleSeconds;
    await computer.run("echo awake");
    await vi.waitFor(async () => expect(await idle()).toBeGreaterThanOrEqual(1), 5000);
    await computer.start("run", "busy", "sleep 30");
    await sleep(1200);
    expect(await idle()).toBe(0);
    await computer.call("DELETE", "/runs/run");
    expect(await idle()).toBe(0);
    await vi.waitFor(async () => expect(await idle()).toBeGreaterThanOrEqual(1), 5000);
  });

  test("a computer sleeps after its idle time, although someone looks at its status", async ({
    createComputer,
  }) => {
    const computer = await createComputer({ limits: { sleepAfterSeconds: 2 } });
    await computer.run("echo awake");
    const looking = setInterval(() => void computer.send("GET", "/status").catch(() => null), 200);
    await computer.sleeps();
    clearInterval(looking);
    expect(await computer.isRunning()).toBe(false);
  });

  test("a silent command keeps it awake and refuses sleep", async ({ createComputer }) => {
    const computer = await createComputer({ limits: { sleepAfterSeconds: 1 } });
    await computer.start("run", "a", "sleep 6; echo finished");
    expect((await computer.call("POST", "/sleep")).status).toBe(409);
    await sleep(5000);
    expect(await computer.isRunning()).toBe(true);
    await computer.sleeps();
    expect(await computer.read("run", "a")).toMatchObject({
      state: { state: "ended", exitCode: 0 },
      output: "finished\n",
    });
  });

  test.for([1, 2, 3])(
    "no command is lost or run twice while computer %i keeps falling asleep",
    { timeout: 120_000 },
    async (_, { createComputer }) => {
      const computer = await createComputer({ limits: { sleepAfterSeconds: 0.05 } });
      const ids = Array.from({ length: 70 }, () => randomUUID());
      let naps = 0;
      for (const [index, id] of ids.entries()) {
        await computer.start("run", id, `echo ${id} >> ~/ran`);
        if (index % 7 === 0) {
          // Around the moment of the check, which comes once a second.
          await sleep(900 + Math.random() * 250);
          naps += (await computer.isRunning()) ? 0 : 1;
        }
      }
      expect(naps).toBeGreaterThan(2);
      await vi.waitFor(async () => {
        const { output } = await computer.run("sort ~/ran");
        expect(output.trim().split("\n")).toEqual(ids.toSorted());
      }, 5000);
    },
  );
});
