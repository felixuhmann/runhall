import { createServer } from "node:http";
import { endpoints } from "@company/shared";
import { beforeAll, expect, it, onTestFinished, vi } from "vite-plus/test";
import { z } from "zod";
import { addCheckpoint, calls, countWaiting, crashDesk, page, titlesOf } from "./crash-desk.ts";
import { listen } from "./devices.ts";
import { db, person, stop, stored, unrestricted, untilRun } from "./harness.ts";
import type { Person } from "./harness.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

let mira: Person;
beforeAll(async () => {
  mira = await person("Mira");
  await noticeLostWorkersAfter(3);
});

/** One whose agents can also send letters. */
const postWorker = () => startWorkerProcess("./test/outside-worker.ts");

it("leaves nothing of a turn when Stop waits for a call", { timeout: 60_000 }, async () => {
  const { origin } = await listen();
  const { workspaceId, ask } = await crashDesk(mira, origin);
  await startWorkerProcess();
  await unrestricted(async (tx) => {
    await addCheckpoint(tx);
    await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON page_revision FOR EACH ROW EXECUTE FUNCTION checkpoint()`;
  });
  const stopping = await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(4720)`;
      const target = await ask(calls([page("Report")]));
      await vi.waitFor(async () => expect(await countWaiting(tx)).toBeGreaterThan(0), {
        timeout: 20_000,
      });
      const stopped = stop(mira, target);
      await vi.waitFor(async () => expect(await countWaiting(tx)).toBeGreaterThan(1));
      return [stopped];
    },
    { timeout: 40_000 },
  );
  await Promise.all(stopping);
  await unrestricted((tx) => tx.$executeRaw`DROP FUNCTION checkpoint() CASCADE`);
  expect(await titlesOf(workspaceId)).toEqual(["Report"]);
  await vi.waitFor(async () => {
    expect(await unrestricted((tx) => tx.turn.count({ where: { workspaceId } }))).toBe(0);
  });
});

it(
  "writes a page once when the worker dies before the device has heard of it",
  { timeout: 90_000 },
  async () => {
    const { origin } = await listen();
    const { workspaceId, ask } = await crashDesk(mira, origin);
    await unrestricted(async (tx) => {
      await addCheckpoint(tx);
      await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON turn_part FOR EACH ROW WHEN (NEW.direction = 'down') EXECUTE FUNCTION checkpoint()`;
    });
    const target = await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(4720)`;
        const worker = await startWorkerProcess();
        const asked = await ask(calls([page("Report")]));
        await vi.waitFor(async () => expect(await countWaiting(tx)).toBeGreaterThan(0), {
          timeout: 20_000,
        });
        await worker.end("SIGKILL");
        return asked;
      },
      { timeout: 40_000 },
    );
    await unrestricted((tx) => tx.$executeRaw`DROP FUNCTION checkpoint() CASCADE`);
    expect(await titlesOf(workspaceId)).toEqual(["Report"]);
    await startWorkerProcess();
    const { events } = await untilRun(mira, target, "complete");
    expect(events.filter(({ kind }) => kind === "step")).toHaveLength(2);
    expect(await titlesOf(workspaceId)).toEqual(["Report"]);
  },
);

it.each([
  ["/before", "post_on"],
  ["/marked", "post_on"],
  ["/deliver", "post_on"],
  ["/before", "post_ask"],
  ["/marked", "post_ask"],
  ["/deliver", "post_ask"],
])(
  "sends a letter at most once when the worker dies at %s of %s",
  { timeout: 90_000 },
  async (point, tool) => {
    const reached = Promise.withResolvers<void>();
    const visits: Array<string> = [];
    const office = createServer((request, response) => {
      const path = request.url ?? "";
      const isFirst = !visits.includes(path);
      visits.push(path);
      if (path === point && isFirst) {
        // Never answers the worker that is about to die.
        reached.resolve();
      } else {
        response.end("Delivered");
      }
    });
    await new Promise<void>((resolve) => {
      office.listen(0, "127.0.0.1", resolve);
    });
    onTestFinished(() => {
      office.close();
      office.closeAllConnections();
    });
    const { port } = z.object({ port: z.number() }).parse(office.address());
    const { origin } = await listen();
    const { workspaceId, ask } = await crashDesk(mira, origin);
    const worker = await postWorker();
    const target = await ask(calls([{ name: tool, input: { port } }]));
    if (tool === "post_ask") {
      const { requests } = await untilRun(mira, target, "complete");
      await mira.ask(
        endpoints.decide,
        { workspaceId, requestId: requests[0]?.id ?? "" },
        { decision: "allow", allowance: "once" },
      );
    }
    await reached.promise;
    await worker.end("SIGKILL");
    await postWorker();
    const { requests } = await untilRun(mira, target, "complete");
    const isKnown = point === "/before";
    expect(visits.filter((path) => path === "/deliver")).toHaveLength(point === "/marked" ? 0 : 1);
    const told = JSON.stringify(await stored(workspaceId).then(({ log }) => log));
    expect(told.includes("It may have worked")).toBe(!isKnown);
    expect(requests.map(({ isDone }) => isDone)).toEqual(tool === "post_ask" ? [isKnown] : []);
  },
);
