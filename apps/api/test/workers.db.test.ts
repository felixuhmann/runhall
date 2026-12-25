import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  addPage,
  askNew,
  found,
  goOn,
  person,
  pickModel,
  say,
  stored,
  unrestricted,
  untilRun,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { MODEL_KEY } from "./model-server.ts";
import { startWorkerProcess } from "./worker-process.ts";

vi.hoisted(() => {
  process.env.DATABASE_URL = process.env.WORKERS_DATABASE_URL;
});

let owner: Person;

beforeAll(async () => {
  owner = await person("Owner");
});

const claimsOf = async (workspaceId: string) => {
  const { log } = await stored(workspaceId);
  return log.flatMap(({ kind, content }) =>
    kind === "step" && typeof content === "object" && content && "claim" in content
      ? [content.claim]
      : [],
  );
};

const jobs = () => unrestricted((tx) => tx.$queryRaw`SELECT to_jsonb(job) FROM pgboss.job`);

const untilSteps = (workspaceId: string, count: number) =>
  vi.waitFor(
    async () => {
      expect((await claimsOf(workspaceId)).length).toBeGreaterThanOrEqual(count);
    },
    { timeout: 10_000 },
  );

describe("a worker process", () => {
  it(
    "cannot write a run that another one took while it was frozen",
    { timeout: 60_000 },
    async () => {
      const workspaceId = await found(owner);
      await pickModel(owner, workspaceId, "steps-20-every-300");
      const frozen = await startWorkerProcess();
      const target = await askNew(owner, workspaceId, "Who answers?");
      await untilSteps(workspaceId, 3);
      frozen.freeze();
      await startWorkerProcess();
      const complete = await untilRun(owner, target, "complete", 45_000);
      const before = await stored(workspaceId);

      frozen.wake();
      // Long enough for the reply it was waiting for, and for the next step if it went on.
      await new Promise((resolve) => {
        setTimeout(resolve, 2000);
      });
      await expect(stored(workspaceId)).resolves.toEqual(before);
      expect(complete.events).toHaveLength(22);
      // Nobody knows what the request cost that the frozen worker was waiting for.
      expect(complete.run.used?.isAtLeast).toBe(true);
      const claims = await claimsOf(workspaceId);
      expect(new Set(claims)).toEqual(new Set([1, 2]));
      expect(claims).toEqual(claims.toSorted((one, other) => Number(one) - Number(other)));
    },
  );

  it("hands its runs over at once when it is told to stop", { timeout: 60_000 }, async () => {
    const workspaceId = await found(owner);
    await pickModel(owner, workspaceId, "steps-20-every-300");
    const [first] = [await startWorkerProcess(), await startWorkerProcess()];
    const targets = await Promise.all(
      ["One?", "Two?", "Three?", "Four?"].map((question) => askNew(owner, workspaceId, question)),
    );
    await untilSteps(workspaceId, 8);
    const stoppedAt = Date.now();
    await expect(first.end("SIGTERM")).resolves.toBe(0);
    await Promise.all(targets.map((target) => untilRun(owner, target, "complete")));
    // Twenty steps take six seconds. Noticing a lost worker would add ten.
    expect(Date.now() - stoppedAt).toBeLessThan(12_000);
  });

  it("prints and queues nothing that people or models wrote", { timeout: 60_000 }, async () => {
    const [question, page, workspaceId] = ["Zanzibar?", "Quillfeather", await found(owner)];
    await addPage(owner, workspaceId, { title: "Zanzibar", body: page });
    const worker = await startWorkerProcess();

    await pickModel(owner, workspaceId, "researcher", { key: MODEL_KEY });
    await untilRun(owner, await askNew(owner, workspaceId, question), "complete");
    await pickModel(owner, workspaceId, "quotes-and-fails", { key: MODEL_KEY });
    await untilRun(owner, await askNew(owner, workspaceId, question), "paused");

    // PostgreSQL quotes the row it refuses.
    await unrestricted(
      (tx) =>
        tx.$executeRaw`ALTER TABLE event ADD CONSTRAINT quotes CHECK (kind <> 'step') NOT VALID`,
    );
    await pickModel(owner, workspaceId, "researcher", { key: MODEL_KEY });
    const target = await askNew(owner, workspaceId, question);
    // The queue keeps why a try failed only until the next one ends.
    const failed = await vi.waitFor(
      async () => {
        const text = JSON.stringify(await jobs());
        expect(text).toContain('"Failed"');
        return text;
      },
      { timeout: 10_000 },
    );
    const { run } = await untilRun(owner, target, "paused", 40_000);
    await unrestricted((tx) => tx.$executeRaw`ALTER TABLE event DROP CONSTRAINT quotes`);
    expect(run.reason).toBe("worker_lost");
    await goOn(owner, target, { text: "Zanzibar once more" });
    await untilRun(owner, target, "complete");

    await pickModel(owner, workspaceId, "notes-60-within-3000", {
      key: MODEL_KEY,
      contextWindow: 3000,
    });
    const long = await askNew(owner, workspaceId, question);
    await say(owner, long, "And Zanzibar");
    const { events } = await untilRun(owner, long, "complete");
    expect(events.map(({ kind }) => kind)).toEqual(expect.arrayContaining(["message", "summary"]));

    await worker.end("SIGTERM");
    expect(worker.printed()).toContain("Working on a run failed");
    expect(failed).not.toContain("violates check constraint");
    for (const text of [worker.printed(), failed, JSON.stringify(await jobs())]) {
      expect(text).not.toMatch(
        /Zanzibar|Quillfeather|sk-scripted|You answer questions|Took everything/u,
      );
    }
  });
});
