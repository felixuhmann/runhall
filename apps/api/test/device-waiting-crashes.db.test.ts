import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { connect, createServer } from "node:net";
import type { Socket } from "node:net";
import { resolve } from "node:path";
import { beforeAll, expect, it, onTestFinished, vi } from "vite-plus/test";
import { z } from "zod";
import type { Answer } from "../../runner/test/anthropic.ts";
import type { Same } from "../../runner/test/desk.ts";
import { addCheckpoint, calls, crashDesk, page, titlesOf } from "./crash-desk.ts";
import { bareDesk, heardSecondsAgo, listen, stepOf, untilWaits } from "./devices.ts";
import {
  modelServer,
  person,
  read,
  say,
  stored,
  unrestricted,
  untilRun,
  untilWants,
} from "./harness.ts";
import type { Target } from "./harness.ts";
import { claudeDesk, macDesks } from "./mac-desk.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

beforeAll(async () => {
  await noticeLostWorkersAfter(3);
});

const eventsOf = async ({ workspaceId }: Target, kind: string) =>
  (await stored(workspaceId)).log.filter((event) => event.kind === kind);
const claimOf = async ({ workspaceId, conversationId }: Target) => {
  const { runs } = await stored(workspaceId);
  return runs.find((run) => run.conversationId === conversationId)?.claim;
};

it.each([true, false])(
  "asks nothing more when the worker dies after the plan was used up, also before the end: %s",
  { timeout: 90_000 },
  async (isOver) => {
    const { origin } = await listen();
    const it = await bareDesk(origin);
    const worker = await startWorkerProcess();
    const target = await it.ask("Hello");
    const { say: tell } = await it.line.begin();
    await vi.waitFor(async () => expect(await claimOf(target)).toBe(1));
    await worker.freezeAtRest();
    tell(2, { kind: "refused", reason: "extra_usage", resetsAt: null, isOver });
    await it.line.next("ack");
    await worker.end("SIGKILL");
    await startWorkerProcess();
    const { run } = await untilRun(it.mira, target, "paused");
    expect(run.reason).toMatchObject({ kind: "plan_failed", because: "extra_usage" });
    expect(await claimOf(target)).toBe(2);
    expect(it.line.heard.filter(({ type }) => type === "begin")).toEqual([]);
  },
);

it(
  "hears that the plan was used up also when the worker dies with the run locked",
  { timeout: 90_000 },
  async () => {
    const { origin } = await listen();
    const { mira, line, ask } = await bareDesk(origin);
    const worker = await startWorkerProcess();
    const target = await ask("Hello");
    const { say: tell } = await line.begin();
    onTestFinished(async () => {
      await unrestricted((tx) => tx.$executeRaw`DROP FUNCTION checkpoint() CASCADE`);
    });
    await unrestricted(async (tx) => {
      await addCheckpoint(tx);
      await tx.$executeRawUnsafe(
        `CREATE TRIGGER checkpoint BEFORE UPDATE OF draft ON run FOR EACH ROW
          WHEN (NEW.conversation_id = '${target.conversationId}' AND NEW.claim = 1) EXECUTE FUNCTION checkpoint()`,
      );
    });
    await unrestricted(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(4720)`;
        await untilWants(tx, /UPDATE "public"\."run" SET "draft"/u);
        worker.freeze();
        tell(2, { kind: "refused", reason: "extra_usage", resetsAt: null, isOver: true });
        await untilWants(tx, /add_turn_part/u);
        // Nothing is confirmed before it is saved.
        expect(line.heard.filter(({ type }) => type === "ack")).toEqual([]);
        await worker.end("SIGKILL");
      },
      { timeout: 60_000 },
    );
    await line.next("ack");
    await startWorkerProcess();
    const { run } = await untilRun(mira, target, "paused");
    expect(run.reason).toMatchObject({ kind: "plan_failed", because: "extra_usage" });
    expect(line.heard.filter(({ type }) => type === "begin")).toEqual([]);
  },
);

it(
  "asks once for a caller and its task when the worker dies before either has paused",
  { timeout: 90_000 },
  async () => {
    const { origin } = await listen();
    const { mira, line, ask } = await bareDesk(origin);
    const worker = await startWorkerProcess();
    const target = await ask("Plan");
    const caller = await line.begin();
    const tasks = [{ title: "May", task: "Look at May" }];
    caller.say(2, stepOf("", { callId: "a", tool: "delegate", input: { tasks } }));
    await line.next("result");
    const task = await line.begin();
    await worker.freezeAtRest();
    task.say(2, { kind: "refused", reason: "extra_usage", resetsAt: null, isOver: false });
    await line.next("ack");
    await worker.end("SIGKILL");
    await startWorkerProcess();
    const both = [caller, task].map(({ begin }) => begin.conversationId);
    for (const conversationId of both) {
      const { run } = await untilRun(mira, { ...target, conversationId }, "paused");
      expect(run.reason).toMatchObject({ kind: "plan_failed", because: "extra_usage" });
    }
    expect(line.heard.filter(({ type }) => type === "begin")).toEqual([]);
    await say(mira, target, null);
    const next = [await line.begin(), await line.begin()];
    expect(next.map(({ begin }) => begin.conversationId).toSorted()).toEqual(both.toSorted());
  },
);

it(
  "lets only one worker park a run, also when a frozen one wakes up",
  { timeout: 90_000 },
  async () => {
    const { origin } = await listen();
    const it = await bareDesk(origin);
    const frozen = await startWorkerProcess();
    const target = await it.ask("Hello");
    await it.line.begin();
    await frozen.freezeAtRest();
    await it.line.hangUp();
    await heardSecondsAgo(it.deviceId, 61);
    await startWorkerProcess();
    await untilWaits(it.mira, target);
    frozen.wake();
    const back = await it.device.dial();
    (await back.begin()).say(2, stepOf("Here."));
    await untilRun(it.mira, target, "complete");
    expect(await eventsOf(target, "waited")).toHaveLength(1);
    expect(await eventsOf(target, "step")).toHaveLength(1);
    expect(back.heard.filter(({ type }) => type === "begin")).toEqual([]);
  },
);

const plan = { env: { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-dummy" } };
const paid: Answer["headers"] = {
  "anthropic-ratelimit-unified-status": "allowed",
  "anthropic-ratelimit-unified-reset": "1900000000",
  "anthropic-ratelimit-unified-overage-status": "allowed",
  "anthropic-ratelimit-unified-overage-in-use": "true",
};

it(
  "makes no further request when the worker dies during the command of a paid answer",
  { timeout: 120_000 },
  async () => {
    const { origin } = await listen();
    const command = "touch begun && sleep 8 && touch made";
    const bash: Answer = { calls: [["Bash", { command }]] };
    const it = await claudeDesk([bash, { text: "It waits." }, { ...bash, headers: paid }], {
      origin,
      settings: plan,
    });
    const worker = await startWorkerProcess();
    const { target, folder } = await it.newThread();
    await it.ask(target);
    await untilRun(it.mira, target, "complete");
    await it.decide(target, "allow");
    await vi.waitFor(() => expect(existsSync(resolve(folder, "begun"))).toBe(true), {
      timeout: 30_000,
    });
    await worker.end("SIGKILL");
    const asked = it.api.asked.length;
    await startWorkerProcess();
    await vi.waitFor(async () => expect((await read(it.mira, target)).run.status).toBe("paused"), {
      timeout: 45_000,
    });
    expect((await read(it.mira, target)).run.reason).toMatchObject({ because: "extra_usage" });
    expect(it.api.asked).toHaveLength(asked);
    // Continue goes on from what is known, and the command is not run again by itself.
    it.answers.push({ text: "Done." });
    await say(it.mira, target, null);
    await untilRun(it.mira, target, "complete");
    expect(await eventsOf(target, "sent")).toHaveLength(1);
  },
);

it.each(Object.entries(macDesks))(
  "makes no further request when the worker dies during a command after which the plan is used up: %s",
  { timeout: 120_000 },
  async (_, desk) => {
    const { origin } = await listen();
    const run: Same = {
      acts: [{ run: "touch begun && sleep 5 && touch made", writes: ["."] }],
    };
    const it = await desk(
      [
        run,
        { text: "It waits." },
        run,
        ...Array.from({ length: 5 }, (): Same => ({ refuses: "limit" })),
      ],
      { origin, settings: plan },
    );
    const worker = await startWorkerProcess();
    const { target, folder } = await it.newThread();
    await it.ask(target);
    await untilRun(it.mira, target, "complete");
    await it.decide(target, "allow");
    await vi.waitFor(() => expect(existsSync(resolve(folder, "begun"))).toBe(true), {
      timeout: 30_000,
    });
    await worker.end("SIGKILL");
    await vi.waitFor(() => expect(it.api.asked).toHaveLength(4), { timeout: 30_000 });
    // The device has told Runhall by then, and nobody there has read it.
    await vi.waitFor(async () => expect(await refusalsOf(target)).toBeGreaterThan(0), 10_000);
    await startWorkerProcess();
    await vi.waitFor(async () => expect((await read(it.mira, target)).run.status).toBe("paused"), {
      timeout: 45_000,
    });
    expect((await read(it.mira, target)).run.reason).toMatchObject({ because: "limit" });
    expect(await it.cards(target)).toMatchObject([{ mac: "done" }]);
    expect(it.api.asked).toHaveLength(4);
    it.answers.splice(0, Infinity, { text: "Done." });
    await say(it.mira, target, null);
    await untilRun(it.mira, target, "complete");
    expect(await eventsOf(target, "sent")).toHaveLength(1);
  },
);
const refusalsOf = async ({ workspaceId }: Target) => {
  const parts = await unrestricted((tx) => tx.turnPart.findMany({ where: { workspaceId } }));
  return parts.filter(({ content }) => JSON.stringify(content).includes("refused")).length;
};

/** The network between a computer and Runhall. While it is cut, nothing arrives and nobody hears why. */
async function network(origin: string) {
  const { port } = new URL(origin);
  const open = new Set<Socket>();
  let isCut = false;
  const server = createServer((near) => {
    const far = connect(Number(port), "127.0.0.1");
    for (const [from, to] of [
      [near, far],
      [far, near],
    ] as const) {
      open.add(from);
      from.on("data", (data) => {
        if (!isCut) {
          to.write(data);
        }
      });
      from.on("error", () => undefined);
      from.on("close", () => {
        open.delete(from);
        if (!isCut) {
          to.destroy();
        }
      });
    }
  });
  await new Promise<void>((ready) => {
    server.listen(0, "127.0.0.1", ready);
  });
  const end = () => {
    for (const socket of open) {
      socket.destroy();
    }
  };
  onTestFinished(() => {
    end();
    server.close();
  });
  const address = z.object({ port: z.number() }).parse(server.address());
  return {
    origin: "http://127.0.0.1:" + address.port,
    cut: () => {
      isCut = true;
    },
    restore: () => {
      isCut = false;
      end();
    },
  };
}

const isOnlyAsleep = { "the network is cut": false, "the computer sleeps": true };
type Cause = keyof typeof isOnlyAsleep;

/** A thread whose model still thinks after it wrote the first page. Once it goes on it writes the second. */
const thinking = {
  scripted: async (origin: string) => {
    const mira = await person("Mira");
    const { workspaceId, device, ask } = await crashDesk(mira, origin);
    const [first, second] = [`Page ${randomUUID()}`, `Page ${randomUUID()}`];
    const held = Promise.withResolvers<void>();
    const reached = Promise.withResolvers<void>();
    modelServer.holdNext(
      (request) => new RegExp(`Created the page \\[${first}`, "u").test(JSON.stringify(request)),
      () => {
        reached.resolve();
        return held.promise;
      },
    );
    const target = await ask(calls([page(first)], [page(second)]));
    await reached.promise;
    return { mira, workspaceId, device, target, first, second, goOn: held.resolve, asked: null };
  },
  claude: (origin: string) => thinkingOn("claude", origin),
  codex: (origin: string) => thinkingOn("codex", origin),
};
async function thinkingOn(name: keyof typeof macDesks, origin: string) {
  const [first, second] = [`Page ${randomUUID()}`, `Page ${randomUUID()}`];
  const held = Promise.withResolvers<void>();
  const it = await macDesks[name](
    [
      { acts: [{ page: first }] },
      { text: "Nobody waits for this.", until: held.promise },
      { acts: [{ page: second }] },
      { text: "Done." },
    ],
    { origin, isApart: true },
  );
  const { target } = await it.newThread();
  await it.ask(target);
  await vi.waitFor(() => expect(it.api.asked).toHaveLength(2), { timeout: 60_000 });
  const { mira, workspaceId } = it;
  return {
    mira,
    workspaceId,
    device: it.runner(),
    target,
    first,
    second,
    goOn: held.resolve,
    asked: it.api.asked,
  };
}

/** The computer is gone for more than a minute, and nobody does anything about it. */
async function goesOnAfter(cause: Cause, name: keyof typeof thinking) {
  const between = await network((await listen()).origin);
  const it = await thinking[name](between.origin);
  const { mira, workspaceId, device, target, first, second } = it;
  const [leave, back] = isOnlyAsleep[cause]
    ? [device.freeze, device.wake]
    : [between.cut, between.restore];
  leave();
  const left = Date.now();
  await vi.waitFor(async () => expect((await read(mira, target)).run.waitsForDevice).toBe(true), {
    timeout: 120_000,
    interval: 500,
  });
  expect(Date.now() - left).toBeGreaterThan(50_000);
  back();
  it.goOn();
  const { events } = await untilRun(mira, target, "complete", 90_000);
  expect(await titlesOf(workspaceId)).toEqual([first, second].toSorted());
  return {
    cause,
    name,
    steps: events.filter(({ kind }) => kind === "step").length,
    waits: (await eventsOf(target, "waited")).length,
    turns: await unrestricted((tx) => tx.turn.count({ where: { workspaceId } })),
    asked: it.asked && it.asked.length,
  };
}

it(
  "goes on by itself after a minute without network or asleep, with one receipt for each call",
  { timeout: 300_000 },
  async () => {
    await startWorkerProcess();
    const cases = (["the network is cut", "the computer sleeps"] as const).flatMap((cause) =>
      (["scripted", "claude", "codex"] as const).map((name) => ({ cause, name })),
    );
    await expect(
      Promise.all(cases.map(({ cause, name }) => goesOnAfter(cause, name))),
    ).resolves.toEqual(
      cases.map(({ cause, name }) => ({
        cause,
        name,
        steps: 3,
        waits: 1,
        turns: 0,
        asked: name === "scripted" ? null : 4,
      })),
    );
  },
);
