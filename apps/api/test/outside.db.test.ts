import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { endpoints } from "@company/shared";
import { beforeAll, expect, it, onTestFinished, vi } from "vite-plus/test";
import {
  askNew,
  found,
  modelServer,
  person,
  pickModel,
  read,
  stop,
  unrestricted,
  untilRun,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

let owner: Person;
beforeAll(async () => {
  owner = await person("Mira");
  await noticeLostWorkersAfter(3);
});

const worker = () => startWorkerProcess("./test/outside-worker.ts");

async function office(pause: string, approval = false) {
  const reached = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const visits: Array<string> = [];
  const server = createServer((req, res) => {
    const path = req.url ?? "";
    visits.push(path);
    if (path === pause && !visits.slice(0, -1).includes(path)) {
      reached.resolve();
      void resume.promise.then(() => res.end("Delivered"));
    } else if (pause === "/drop" && path === "/deliver") {
      res.destroy();
    } else {
      res.end("Delivered");
    }
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  onTestFinished(() => {
    resume.resolve();
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Missing port");
  }
  const workspaceId = await found(owner);
  const model = await pickModel(owner, workspaceId, "teammate");
  const agentId = randomUUID();
  await owner.ask(
    endpoints.createAgent,
    { workspaceId, agentId },
    {
      name: "Mail",
      skillIds: [],
      instructions: "Post letters.",
      model,
      face: "📬",
      access: { kind: "private" },
    },
  );
  const first = await worker();
  const question =
    "Show tools. Calls: " +
    JSON.stringify([{ name: approval ? "post_ask" : "post_on", input: { port: address.port } }]);
  if (pause === "/saved") {
    modelServer.holdNext(
      ({ messages }) => JSON.stringify(messages.at(-1)).includes("Delivered"),
      () => {
        reached.resolve();
        return resume.promise;
      },
    );
  }
  const target = await askNew(owner, workspaceId, question, agentId);
  if (approval) {
    const waiting = await untilRun(owner, target, "complete");
    const requestId = waiting.requests[0]?.id ?? "";
    await owner.ask(
      endpoints.decide,
      { workspaceId, requestId },
      { decision: "allow", allowance: "once" },
    );
  }
  const log = () =>
    unrestricted((tx) =>
      tx.event.findMany({
        where: { workspaceId, kind: { in: ["sent", "result", "made"] } },
        orderBy: { position: "asc" },
      }),
    );
  const finished = () => untilRun(owner, target, "complete");
  return { first, target, visits, reached: reached.promise, resume: resume.resolve, log, finished };
}

it.each(["/before", "/marked", "/deliver", "/saved"])(
  "crash at %s preserves one outcome",
  { timeout: 90_000 },
  async (point) => {
    const { first, visits, reached, log, finished } = await office(point);
    await reached;
    await first.end("SIGKILL");
    expect((await log()).map((row) => row.kind)).toEqual(
      point === "/before" ? [] : point === "/saved" ? ["sent", "result"] : ["sent"],
    );
    await worker();
    const { events } = await finished();
    expect(visits.filter((path) => path === "/deliver")).toHaveLength(point === "/marked" ? 0 : 1);
    expect((await log()).map((row) => row.kind)).toEqual(["sent", "result"]);
    expect(events.at(-1)).toMatchObject({
      text: expect.stringContaining(
        point === "/before" || point === "/saved" ? "Delivered" : "It may have worked",
      ),
    });
  },
);

it.each(["stop", "claim"])("does not dispatch after losing the run to %s", async (reason) => {
  const { target, visits, reached, resume, log } = await office("/before");
  await reached;
  if (reason === "stop") {
    await stop(owner, target);
  } else {
    await unrestricted((tx) =>
      tx.run.updateMany({ where: target, data: { claim: { increment: 1 } } }),
    );
  }
  resume();
  await vi.waitFor(() => expect(visits).toContain("/blocked"), { timeout: 5000 });
  expect(visits).not.toContain("/deliver");
  expect(await log()).toEqual([]);
});

it(
  "finishes an approved card on Stop even if the worker has died",
  { timeout: 90_000 },
  async () => {
    const { first, target, reached, log, visits } = await office("/deliver", true);
    await reached;
    await first.end("SIGKILL");
    await stop(owner, target);
    expect((await read(owner, target)).requests[0]).toMatchObject({
      isDone: false,
      result: expect.stringContaining("It may have worked"),
    });
    expect((await log()).at(-1)).toMatchObject({ kind: "made", content: { hasRun: true } });
    expect(visits.filter((path) => path === "/deliver")).toHaveLength(1);
  },
);

it.each([false, true])("keeps a late answer after Stop (approved: %s)", async (approval) => {
  const { target, reached, resume, log } = await office("/deliver", approval);
  await reached;
  await stop(owner, target);
  resume();
  await vi.waitFor(
    async () =>
      expect((await log()).at(-1)).toMatchObject({
        kind: approval ? "made" : "result",
        content: { output: "Delivered" },
      }),
    { timeout: 5000 },
  );
});

it("saves a lost reply once on the approved call and tells the model", async () => {
  const { finished, visits, log } = await office("/drop", true);
  const { requests, events } = await finished();
  expect(requests[0]).toMatchObject({
    isDone: false,
    result: expect.stringContaining("It may have worked"),
  });
  expect(events.at(-1)).toMatchObject({ text: expect.stringContaining("It may have worked") });
  expect(visits.filter((path) => path === "/deliver")).toHaveLength(1);
  expect((await log()).map((row) => row.kind)).toEqual(["result", "sent", "made"]);
});

it(
  "a late answer cannot replace the receipt saved by a takeover",
  { timeout: 90_000 },
  async () => {
    const { first, visits, reached, resume, log, finished } = await office("/deliver", true);
    await reached;
    first.freeze();
    await worker();
    const { requests } = await finished();
    expect(requests[0]?.result).toContain("It may have worked");
    resume();
    first.wake();
    await first.end("SIGTERM");
    expect(visits.filter((path) => path === "/deliver")).toHaveLength(1);
    expect(await log()).toMatchObject([
      { kind: "result" },
      { kind: "sent" },
      { kind: "made", content: { output: expect.stringContaining("It may have worked") } },
    ]);
  },
);

it(
  "does not deliver twice when the first receipt transaction rolls back",
  { timeout: 90_000 },
  async () => {
    const { visits, reached, resume, log, finished } = await office("/deliver");
    await reached;
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE SEQUENCE receipt_attempt`;
      await tx.$executeRaw`CREATE FUNCTION refuse_first_receipt() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
      BEGIN
      IF nextval('receipt_attempt') = 1 THEN RAISE EXCEPTION 'Lost receipt'; END IF;
      RETURN NEW;
      END $$`;
      await tx.$executeRaw`CREATE TRIGGER refuse_first_receipt BEFORE INSERT ON event FOR EACH ROW
      WHEN (NEW.kind = 'result') EXECUTE FUNCTION refuse_first_receipt()`;
    });
    resume();
    const { events } = await finished();
    expect(events.at(-1)).toMatchObject({ text: expect.stringContaining("It may have worked") });
    expect(visits.filter((path) => path === "/deliver")).toHaveLength(1);
    expect((await log()).map((row) => row.kind)).toEqual(["sent", "result"]);
  },
);
