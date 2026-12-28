import { randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { beforeAll, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { calls, crashDesk, page, titlesOf } from "./crash-desk.ts";
import { listen, startApiProcess } from "./devices.ts";
import { person, read, stored, unrestricted } from "./harness.ts";
import type { Person } from "./harness.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

const isFull = Boolean(process.env.FULL_CRASH_TEST);
// A run pauses when too many workers die without a step of it, so the full test needs longer breaks.
const [THREADS, STEPS, KILLS, LONGEST_PAUSE] = isFull ? [12, 20, 24, 5000] : [3, 10, 5, 1500];

const step = z.object({
  messages: z.array(z.object({ content: z.array(z.looseObject({ type: z.string() })) })),
});

let mira: Person;
beforeAll(async () => {
  mira = await person("Mira");
  await noticeLostWorkersAfter(3);
});

it(
  `finishes ${THREADS} threads on a device while everything is killed`,
  { timeout: 600_000 },
  async () => {
    const probe = await listen();
    await probe.stop();
    const { port, origin } = probe;
    let api = await startApiProcess(port);
    let workers = await Promise.all([startWorkerProcess(), startWorkerProcess()]);
    const { workspaceId, device, ask } = await crashDesk(mira, origin);
    const titles = Array.from({ length: THREADS }, (_, thread) =>
      Array.from({ length: STEPS - 1 }, (__, index) => `Page ${thread}.${index}`),
    );
    const targets = await Promise.all(
      titles.map((each) => ask(calls(...each.map((title) => [page(title)])))),
    );
    const isOpen = async () =>
      (await stored(workspaceId)).runs.some(
        ({ status }) => status === "queued" || status === "running",
      );

    const kills = { worker: 0, api: 0, runner: 0, frozen: 0 };
    for (let kill = 0; kill < KILLS && (await isOpen()); kill += 1) {
      await sleep(randomInt(200, LONGEST_PAUSE));
      const what = (["worker", "runner", "api", "frozen"] as const)[kill % 4] ?? "worker";
      kills[what] += 1;
      if (what === "worker") {
        await Promise.all(workers.map((worker) => worker.end("SIGKILL")));
        workers = await Promise.all([startWorkerProcess(), startWorkerProcess()]);
      } else if (what === "api") {
        await api.kill();
        api = await startApiProcess(port);
      } else if (what === "frozen") {
        // Longer than the queue waits for a worker, so another one has its runs when it wakes up.
        workers[0]?.freeze();
        device.freeze();
        await sleep(6000);
        device.wake();
        workers[0]?.wake();
      } else {
        await device.restart();
      }
    }
    await vi.waitFor(async () => expect(await isOpen()).toBe(false), {
      timeout: 200_000,
      interval: 500,
    });

    console.info(JSON.stringify({ threads: THREADS, steps: STEPS, kills }));
    const states = await Promise.all(targets.map((target) => read(mira, target)));
    expect(states.map(({ run }) => [run.status, run.reason])).toEqual(
      targets.map(() => ["complete", null]),
    );
    expect(await titlesOf(workspaceId)).toEqual(titles.flat().toSorted());
    const { log, usage } = await stored(workspaceId);
    for (const [index, { conversationId }] of targets.entries()) {
      const events = log.filter((event) => event.conversationId === conversationId);
      expect(events.map(({ position }) => position)).toEqual(events.map((_, at) => at + 1));
      const made = events
        .filter(({ kind }) => kind === "step")
        .flatMap(({ content }) => step.parse(content).messages.flatMap((it) => it.content))
        .flatMap((part) => (part.type === "tool-call" ? [part.input] : []));
      expect(made).toMatchObject((titles[index] ?? []).map((title) => ({ title })));
    }
    expect(usage).toEqual([]);
    await vi.waitFor(async () => {
      expect(await unrestricted((tx) => tx.turn.count({ where: { workspaceId } }))).toBe(0);
    });
  },
);
