import type { Transaction } from "@company/db";
import { beforeAll, expect, it, vi } from "vite-plus/test";
import { addCheckpoint, calls, countWaiting, crashDesk, page, titlesOf } from "./crash-desk.ts";
import { listen } from "./devices.ts";
import {
  db,
  holdAnswer,
  person,
  requestsAbout,
  say,
  stored,
  unrestricted,
  untilRun,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

let mira: Person;
beforeAll(async () => {
  mira = await person("Mira");
  await noticeLostWorkersAfter(3);
});

const untilHeld = (tx: Transaction) =>
  vi.waitFor(async () => expect(await countWaiting(tx)).toBeGreaterThan(0), { timeout: 20_000 });
const untilDown = (workspaceId: string) =>
  vi.waitFor(
    async () => {
      const where = { workspaceId, direction: "down" as const };
      expect(await unrestricted((tx) => tx.turnPart.count({ where }))).toBe(1);
    },
    { timeout: 20_000 },
  );

// What dies, and whether the message had reached the computer by then.
it.each([
  ["worker", "before"],
  ["worker", "after"],
  ["runner", "before"],
  ["runner", "after"],
] as const)(
  "keeps a message once and answers it when the %s dies %s it has gone down",
  { timeout: 90_000 },
  async (what, when) => {
    const { origin } = await listen();
    const { workspaceId, device, ask } = await crashDesk(mira, origin);
    const title = `Report ${what} ${when}`;
    // The scripted model does what the newest words say.
    const words = calls([page(title)]);
    let worker = await startWorkerProcess();
    const kill = async () => {
      if (what === "worker") {
        await worker.end("SIGKILL");
        worker = await startWorkerProcess();
      } else {
        await device.restart();
      }
    };
    const question = `Wait for the ${what}, ${when}`;
    const held = holdAnswer(question);
    const target = await ask(question);
    await held.entered;
    if (when === "before") {
      await unrestricted(async (tx) => {
        await addCheckpoint(tx);
        await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON turn_part FOR EACH ROW WHEN (NEW.direction = 'down') EXECUTE FUNCTION checkpoint()`;
      });
      await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(4720)`;
          await say(mira, target, words);
          await untilHeld(tx);
          await kill();
        },
        { timeout: 60_000 },
      );
      await unrestricted((tx) => tx.$executeRaw`DROP FUNCTION checkpoint() CASCADE`);
    } else {
      await say(mira, target, words);
      await untilDown(workspaceId);
      await kill();
    }
    held.release();
    await untilRun(mira, target, "complete");
    const { log } = await stored(workspaceId);
    expect(log.filter(({ kind }) => kind === "message")).toHaveLength(1);
    expect(await titlesOf(workspaceId)).toEqual([title]);
    const last = JSON.stringify(requestsAbout(question).at(-1)?.body);
    expect(last.split(JSON.stringify(words).slice(1, -1))).toHaveLength(2);
  },
);
