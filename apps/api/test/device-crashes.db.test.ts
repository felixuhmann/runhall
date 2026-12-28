import { randomInt, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Transaction } from "@company/db";
import { endpoints } from "@company/shared";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { z } from "zod";
import type { Answer } from "../../runner/test/anthropic.ts";
import { scripted } from "../../runner/test/scripted.ts";
import { claudeDesk } from "./claude.ts";
import { runner } from "./runner.ts";
import { listen, startApiProcess, startDevice, untilOnline } from "./devices.ts";
import {
  db,
  found,
  helperOf,
  modelServer,
  person,
  read,
  stop,
  stored,
  unrestricted,
  untilRun,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { MODEL_KEY } from "./model-server.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

const isFull = Boolean(process.env.FULL_CRASH_TEST);
// A run pauses when too many workers die without a step of it, so the full test needs longer breaks.
const [THREADS, STEPS, KILLS, LONGEST_PAUSE] = isFull ? [12, 20, 24, 5000] : [3, 10, 5, 1500];

let mira: Person;
beforeAll(async () => {
  mira = await person("Mira");
  await noticeLostWorkersAfter(3);
});

const harness = scripted({
  url: modelServer.origin + "/v1",
  key: MODEL_KEY,
  models: ["follows", "teammate"].map((name) => ({ name, title: name, contextWindow: null })),
});

async function desk(origin: string) {
  const workspaceId = await found(mira);
  const agentId = await helperOf(mira, workspaceId);
  const device = await startDevice(mira, workspaceId, { origin, harnesses: [harness] });
  const { requestId: deviceId } = device;
  await vi.waitFor(async () => {
    const { devices } = await mira.ask(endpoints.modelChoices, { workspaceId }, null);
    expect(devices).toHaveLength(1);
  });
  const ask = async (question: string, model = "follows") => {
    const target = { workspaceId, conversationId: randomUUID() };
    await mira.ask(endpoints.ask, target, {
      agentId,
      shared: false,
      question,
      files: [],
      skills: [],
      model: { deviceId, harness: "scripted", model },
    });
    return target;
  };
  return { workspaceId, device, deviceId, ask };
}

/** One whose agents can also send letters. */
const postWorker = () => startWorkerProcess("./test/outside-worker.ts");

const calls = (...steps: Array<Array<{ name: string; input: object }>>) =>
  "Calls: " + JSON.stringify(steps);
const page = (title: string) => ({
  name: "write_page",
  input: { title, body: "Costs fell.", readers: "everyone" },
});
const titlesOf = async (workspaceId: string) =>
  (await stored(workspaceId)).revisions
    .flatMap(({ title }) => (title === "Home" ? [] : [title]))
    .toSorted();

/** For a trigger that waits as long as the test holds lock 4720. */
const addCheckpoint = (tx: Transaction) =>
  tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN PERFORM pg_advisory_xact_lock(4720); RETURN NEW; END $$`;

/** How many wait for this transaction, or for one that does. */
async function countWaiting(tx: Transaction) {
  const [found] = await tx.$queryRaw<[{ count: number }]>`
    WITH RECURSIVE behind AS (
      SELECT pg_backend_pid() AS pid
      UNION
      SELECT l.pid FROM pg_locks l JOIN behind ON behind.pid = ANY(pg_blocking_pids(l.pid))
      WHERE NOT l.granted
    )
    SELECT count(*)::int - 1 AS "count" FROM behind`;
  return found.count;
}

it("leaves nothing of a turn when Stop waits for a call", { timeout: 60_000 }, async () => {
  const { origin } = await listen();
  const { workspaceId, ask } = await desk(origin);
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
    const { workspaceId, ask } = await desk(origin);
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
    const { workspaceId, ask } = await desk(origin);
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

/** A thread whose Claude waits with a card for this command, and then makes it again. */
const waitingFor = async (command: string, ...rest: Array<Answer>) => {
  const { origin } = await listen();
  const bash: Answer = { calls: [["Bash", { command }]] };
  const it = await claudeDesk([bash, { text: "It waits." }, bash, ...rest], { origin });
  const worker = await startWorkerProcess();
  const { target, folder } = await it.newThread();
  await it.ask(target);
  await untilRun(it.mira, target, "complete");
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

const step = z.object({
  messages: z.array(z.object({ content: z.array(z.looseObject({ type: z.string() })) })),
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
    const { workspaceId, device, deviceId, ask } = await desk(origin);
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

    let { off } = device;
    const restartRunner = async () => {
      // Its turns are only in its memory, so an end of any kind loses them.
      off.abort();
      await untilOnline(mira, workspaceId, deviceId, false);
      off = new AbortController();
      device.start(runner.version, off.signal, [harness]).catch(() => undefined);
      await untilOnline(mira, workspaceId, deviceId);
    };
    const kills = { worker: 0, api: 0, runner: 0 };
    for (let kill = 0; kill < KILLS && (await isOpen()); kill += 1) {
      await sleep(randomInt(200, LONGEST_PAUSE));
      const what = (["worker", "runner", "api"] as const)[kill % 3] ?? "worker";
      kills[what] += 1;
      if (what === "worker") {
        await Promise.all(workers.map((worker) => worker.end("SIGKILL")));
        workers = await Promise.all([startWorkerProcess(), startWorkerProcess()]);
      } else if (what === "api") {
        await api.kill();
        api = await startApiProcess(port);
      } else {
        await restartRunner();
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
