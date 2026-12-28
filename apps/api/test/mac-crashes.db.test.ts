import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import type { Answer } from "../../runner/test/anthropic.ts";
import { claudeDesk } from "./claude.ts";
import { addCheckpoint, countWaiting } from "./crash-desk.ts";
import { listen } from "./devices.ts";
import { db, read, unrestricted, untilRun } from "./harness.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

beforeAll(() => noticeLostWorkersAfter(3));

/** A thread whose Claude waits with a card for this command, and then makes it again. */
const waitingFor = async (command: string, ...rest: Array<Answer>) => {
  const { origin } = await listen();
  const bash: Answer = { calls: [["Bash", { command }]] };
  const it = await claudeDesk([bash, { text: "It waits." }, bash, ...rest], {
    origin,
    isApart: true,
  });
  const worker = await startWorkerProcess();
  const { target, folder } = await it.newThread();
  await it.ask(target);
  await untilRun(it.mira, target, "complete");
  // A command goes on when its runner is killed.
  onTestFinished(() => writeFile(resolve(folder, "go"), ""));
  const lines = () => readFile(resolve(folder, "made"), "utf8").catch(() => "");
  const untilEnd = () =>
    vi.waitFor(
      async () => {
        expect((await it.cards(target)).map(({ mac }) => mac)).not.toContain("waiting");
        expect((await read(it.mira, target)).run.status).toBe("complete");
      },
      { timeout: 40_000, interval: 200 },
    );
  return { ...it, bash, worker, target, lines, untilEnd };
};

/** Kills the worker while it saves the event that `when` describes. */
const killAt = async (
  when: "NEW.kind = 'sent'" | "NEW.kind = 'made'",
  {
    worker,
    decide,
    target,
  }: Pick<Awaited<ReturnType<typeof waitingFor>>, "worker" | "decide" | "target">,
) => {
  await unrestricted(async (tx) => {
    await addCheckpoint(tx);
    await tx.$executeRawUnsafe(
      `CREATE TRIGGER checkpoint BEFORE INSERT ON event FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION checkpoint()`,
    );
  });
  await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(4720)`;
      await decide(target, "allow");
      await vi.waitFor(async () => expect(await countWaiting(tx)).toBeGreaterThan(0), {
        timeout: 30_000,
      });
      await worker.end("SIGKILL");
    },
    { timeout: 60_000 },
  );
  await unrestricted((tx) => tx.$executeRaw`DROP FUNCTION checkpoint() CASCADE`);
  await startWorkerProcess();
};

describe("a command on the Mac that someone allowed", { timeout: 120_000 }, () => {
  const HANGS = "echo x >> made; while [ ! -f go ]; do sleep 0.1; done";

  it("runs once when the worker dies before it says so", async () => {
    const it = await waitingFor("echo x >> made");
    it.answers.push(it.bash, { text: "Done." });
    await killAt("NEW.kind = 'sent'", it);
    await it.untilEnd();
    expect(await it.lines()).toBe("x\n");
    expect(await it.cards(it.target)).toMatchObject([{ mac: "done" }]);
  });

  it("runs once when the worker dies before it saves what came of it", async () => {
    const it = await waitingFor("echo x >> made", { text: "Done." }, { text: "Done." });
    await killAt("NEW.kind = 'made'", it);
    await it.untilEnd();
    expect(await it.lines()).toBe("x\n");
    expect(await it.cards(it.target)).toMatchObject([{ mac: "done" }]);
  });

  it.each(["worker", "runner"])("never runs again when the %s dies meanwhile", async (what) => {
    const it = await waitingFor(HANGS, { text: "Nobody knows." });
    await it.decide(it.target, "allow");
    await vi.waitFor(async () => expect(await it.lines()).toBe("x\n"), { timeout: 30_000 });
    if (what === "worker") {
      await it.worker.end("SIGKILL");
      await startWorkerProcess();
    } else {
      await it.restart();
    }
    await it.untilEnd();
    expect(await it.lines()).toBe("x\n");
    expect(await it.cards(it.target)).toMatchObject([{ mac: "unknown" }]);
    expect(JSON.stringify(it.api.asked.at(-1)?.messages)).toContain("It may have been done");
  });
});
