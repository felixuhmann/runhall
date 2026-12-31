import { randomInt, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { api } from "@company/shared";
import { beforeAll, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { handOffs } from "./hand-offs.ts";
import {
  askNew,
  db,
  unrestricted,
  found,
  helperOf,
  holdDeliveries,
  releaseDeliveries,
  modelServer,
  person,
  pickModel,
  say,
  setBudget,
  stored,
  untilRead,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

const isFull = Boolean(process.env.FULL_CRASH_TEST);
const [RUNS, STEPS, WORKERS, MAX_KILLS, LONGEST_PAUSE] = isFull
  ? [50, 40, 6, 30, 1500]
  : [8, 12, 3, 4, 800];

const call = z.object({ type: z.literal("tool-call"), toolCallId: z.string(), input: z.unknown() });
const savedStep = z.object({
  messages: z.array(z.object({ content: z.array(z.unknown()) })),
  claim: z.int(),
});
const request = z.object({
  messages: z.array(
    z.object({
      role: z.string(),
      content: z.unknown(),
      tool_calls: z.array(z.object({ id: z.string() })).default([]),
    }),
  ),
});

let owner: Person;

beforeAll(async () => {
  owner = await person("Owner");
});

it(
  `finishes ${RUNS} runs of ${STEPS} steps while workers are killed`,
  { timeout: 300_000 },
  async () => {
    const workspaceId = await found(owner);
    // The last step is the answer.
    await pickModel(owner, workspaceId, `steps-${STEPS - 1}-every-300`);
    if (!isFull) {
      await noticeLostWorkersAfter(3);
    }
    const workers = await Promise.all(Array.from({ length: WORKERS }, startWorkerProcess));
    // Looking back after so many steps would make requests of its own.
    const agentId = await helperOf(owner, workspaceId);
    await owner.ask(api.learning.setLearns, { workspaceId, agentId }, { learns: false });
    const before = modelServer.requests.length;
    const startedAt = Date.now();
    const targets = await Promise.all(
      Array.from({ length: RUNS }, (_, index) => askNew(owner, workspaceId, `Question ${index}.`)),
    );
    const isOpen = async () =>
      (await stored(workspaceId)).runs.some(
        ({ status }) => status === "queued" || status === "running",
      );

    /** Until a worker is busy, or all is done. */
    const untilWorking = () =>
      vi.waitFor(async () => {
        const states = (await stored(workspaceId)).runs.map(({ status }) => status);
        expect(states.includes("running") || !states.includes("queued")).toBe(true);
      }, 60_000);
    const untilClosed = () =>
      vi.waitFor(async () => expect(await isOpen()).toBe(false), {
        timeout: 240_000,
        interval: 500,
      });
    const interrupt = async () => {
      await Promise.all(targets.map((target) => say(owner, target, "Hurry")));
      await setBudget(owner, workspaceId, { unit: "usd", amount: 0.0001 });
      await untilClosed();
      await setBudget(owner, workspaceId, null);
      await Promise.all(targets.map((target) => say(owner, target, null)));
    };

    let kills = 0;
    while (kills < MAX_KILLS && (await isOpen())) {
      await new Promise((resolve) => {
        setTimeout(resolve, randomInt(100, LONGEST_PAUSE));
      });
      // In the short test all of them die while they work, or each death could hit an idle one.
      await untilWorking();
      const dying = workers.splice(0, isFull ? 1 : WORKERS);
      await Promise.all(dying.map((worker) => worker.end("SIGKILL")));
      kills += 1;
      workers.push(...(await Promise.all(dying.map(() => startWorkerProcess()))));
      if (kills === 1) {
        await interrupt();
      }
    }
    await untilClosed();

    const { runs, log, usage } = await stored(workspaceId);
    const requests = modelServer.requests.slice(before).map(({ body }) => {
      const { messages } = request.parse(body);
      return {
        question: messages.find(({ role }) => role === "user")?.content,
        calls: messages.flatMap(({ tool_calls: made }) => made.map(({ id }) => id)),
      };
    });
    const [lost, repeated, disordered] = [new Set(), new Set(), new Set()];
    for (const { id, conversationId } of runs) {
      const events = log.filter((event) => event.conversationId === conversationId);
      const [question] = events;
      const steps = events.filter(({ kind }) => kind === "step");
      const calls = steps.flatMap(({ content }) =>
        savedStep
          .parse(content)
          .messages.flatMap((message) =>
            message.content.flatMap((part) => call.safeParse(part).data ?? []),
          ),
      );
      const wanted = Array.from({ length: STEPS - 1 }, (_, index) => ({
        query: `step ${index + 1}`,
      }));
      if (JSON.stringify(calls.map(({ input }) => input)) !== JSON.stringify(wanted)) {
        lost.add(id);
      }
      if (events.some(({ position }, index) => position !== index + 1)) {
        disordered.add(id);
      }
      const text = z.object({ text: z.string() }).parse(question?.content).text;
      const callIds = calls.map(({ toolCallId }) => toolCallId);
      let furthest = 0;
      for (const { calls: known } of requests.filter((sent) => sent.question === text)) {
        // A request with fewer steps than an earlier one repeats a finished step.
        if (known.length < furthest) {
          repeated.add(id);
        }
        furthest = Math.max(furthest, known.length);
        if (known.some((callId, index) => callId !== callIds[index])) {
          disordered.add(id);
        }
      }
    }
    const countOf = (wanted: string) => log.filter(({ kind }) => kind === wanted).length;
    const [saved, continued] = [countOf("step"), countOf("continued")];
    // Each Continue makes one more claim than the workers that were lost.
    const takeovers = runs.reduce((sum, { claim }) => sum + claim - 1, 0) - continued;
    console.info(
      JSON.stringify({
        runs: runs.length,
        complete: runs.filter(({ status }) => status === "complete").length,
        steps: saved,
        continued,
        kills,
        takeovers,
        requests: requests.length,
        lost: lost.size,
        repeated: repeated.size,
        disordered: disordered.size,
        seconds: Math.round((Date.now() - startedAt) / 1000),
      }),
    );
    expect(takeovers).toBeGreaterThan(0);
    expect(runs.filter(({ status }) => status !== "complete")).toEqual([]);
    expect([saved, countOf("message"), continued]).toEqual([RUNS * STEPS, RUNS, RUNS]);
    expect(usage).toMatchObject([{ tokensIn: saved * 20, tokensOut: saved * 5 }]);
    expect([lost, repeated, disordered]).toEqual([new Set(), new Set(), new Set()]);
    // A worker that dies while it reads passages for the search leaves them to the next one.
    await untilRead();
  },
);

it(
  "recovers both saved calls and delivers the two committed answers once",
  { timeout: 90_000 },
  async () => {
    const workspaceId = await found(owner);
    const model = await pickModel(owner, workspaceId, "teammate");
    const create = async (name: string) => {
      const agentId = randomUUID();
      await owner.ask(
        api.agents.create,
        { workspaceId, agentId },
        {
          name,
          model,
          instructions: "Prepare the report.",
          face: "📊",
          skillIds: [],
          access: { kind: "public", reads: [], edits: [] },
        },
      );
      return agentId;
    };
    const agentId = await create("Research");
    const finance = await create("Finance");
    const writer = await create("Writer");
    const conversationId = randomUUID();
    const question =
      "Calls: " +
      JSON.stringify(
        [finance, writer].map((id, index) => ({
          name: "delegate",
          input: { tasks: [{ agentId: id, title: String(index + 1), task: "Report." }] },
        })),
      );
    await noticeLostWorkersAfter(3);
    // Stop at the insert of each task. Hold back the jobs that would deliver either result.
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN PERFORM pg_advisory_xact_lock(4700 + NEW.title::integer); RETURN NEW; END $$`;
      await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON task FOR EACH ROW EXECUTE FUNCTION checkpoint()`;
    });
    await holdDeliveries();
    for (const index of [1, 2]) {
      await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(4700 + ${index}::integer)`;
          const worker = await startWorkerProcess();
          if (index === 1) {
            await owner.ask(
              api.conversations.ask,
              { workspaceId, conversationId },
              { agentId, shared: true, question, files: [], skills: [] },
            );
          }
          await vi.waitFor(
            async () => {
              const rows = await tx.$queryRaw<
                Array<{ pid: number }>
              >`SELECT pid FROM pg_locks WHERE NOT granted AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`;
              expect(rows.length).toBeGreaterThan(0);
            },
            { timeout: 20_000 },
          );
          await worker.end("SIGKILL");
        },
        { timeout: 30_000 },
      );
      const { tasks, log } = await stored(workspaceId);
      expect(tasks).toHaveLength(index - 1);
      expect(log.filter((it) => it.kind === "result")).toHaveLength(index - 1);
      expect(
        log.filter((it) => it.kind === "step" && it.conversationId === conversationId),
      ).toHaveLength(1);
    }
    const worker = await startWorkerProcess();
    await vi.waitFor(
      async () => {
        const { tasks, runs } = await stored(workspaceId);
        expect(tasks.filter((it) => it.endedAt)).toHaveLength(2);
        expect(runs.filter((it) => it.status === "complete")).toHaveLength(3);
      },
      { timeout: 25_000, interval: 200 },
    );
    await worker.end("SIGKILL");
    await unrestricted(async (tx) => {
      await tx.$executeRaw`DROP FUNCTION checkpoint() CASCADE`;
    });
    expect(await releaseDeliveries()).toBeGreaterThanOrEqual(2);
    await Promise.all([startWorkerProcess(), startWorkerProcess()]);
    await vi.waitFor(
      async () => {
        const { tasks, runs, log } = await stored(workspaceId);
        expect(runs.map((it) => it.status)).toEqual(Array.from({ length: 4 }, () => "complete"));
        expect(tasks.map((it) => it.agentId).toSorted()).toEqual([finance, writer].toSorted());
        expect(log.filter((it) => it.kind === "result")).toHaveLength(2);
        expect(log.filter((it) => it.kind === "results")).toMatchObject([
          { content: { done: [{}, {}] } },
        ]);
      },
      { timeout: 15_000, interval: 200 },
    );
  },
);

it(
  "delivers both calls of each step together across random worker deaths",
  { timeout: 300_000 },
  async () => {
    const count = isFull ? 48 : 6;
    const batch = await handOffs(owner, count);
    if (!isFull) {
      await noticeLostWorkersAfter(3);
    }
    const workers = await Promise.all(Array.from({ length: 3 }, startWorkerProcess));
    await batch.start();
    let kills = 0;
    while (kills < (isFull ? 6 : 2) && !(await batch.finished())) {
      await sleep(randomInt(100, 600));
      // In the short test all of them die while they work, or each death could hit an idle one.
      await batch.untilWorking();
      const dying = workers.splice(0, isFull ? 1 : 3);
      await Promise.all(dying.map((worker) => worker.end("SIGKILL")));
      kills += 1;
      workers.push(...(await Promise.all(dying.map(() => startWorkerProcess()))));
    }
    await batch.untilFinished();
    const runs = await batch.check();
    const takeovers = runs.filter((it) => it.claim > 1).length;
    expect(takeovers).toBeGreaterThan(0);
    console.info(JSON.stringify({ requests: count, tasks: 2 * count, kills, takeovers }));
  },
);

it(
  "writes one message into another thread when the worker dies before and after it is saved",
  { timeout: 90_000 },
  async () => {
    const workspaceId = await found(owner);
    const model = await pickModel(owner, workspaceId, "teammate");
    const agentId = randomUUID();
    await owner.ask(
      api.agents.create,
      { workspaceId, agentId },
      {
        skillIds: [],
        name: "Research",
        model,
        instructions: "Prepare the report.",
        face: "📊",
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    const thread = async (question: string) => {
      const conversationId = randomUUID();
      await owner.ask(
        api.conversations.ask,
        { workspaceId, conversationId },
        { files: [], skills: [], agentId, shared: true, question },
      );
      return conversationId;
    };
    const complete = (count: number) =>
      vi.waitFor(
        async () => {
          const { runs } = await stored(workspaceId);
          expect(runs.map((it) => it.status)).toEqual(
            Array.from({ length: count }, () => "complete"),
          );
        },
        { timeout: 25_000, interval: 200 },
      );
    await noticeLostWorkersAfter(3);
    const first = await startWorkerProcess();
    const target = await thread("Task about May");
    await complete(1);

    // The first worker stops while it writes the message, before anything is saved.
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN PERFORM pg_advisory_xact_lock(4710); RETURN NEW; END $$`;
      await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON event FOR EACH ROW WHEN (NEW.kind = 'result') EXECUTE FUNCTION checkpoint()`;
    });
    // The second one stops once it is saved, while the model reads the result.
    const entered = Promise.withResolvers<void>();
    modelServer.holdNext(
      ({ messages }) =>
        messages.at(-1)?.role === "tool" && JSON.stringify(messages).includes("June is ready."),
      () => {
        entered.resolve();
        return new Promise(() => {});
      },
    );
    const input = { threadId: target, text: "June is ready.", wake: true };
    await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(4710)`;
        await thread("Calls: " + JSON.stringify([{ name: "message_thread", input }]));
        await vi.waitFor(
          async () => {
            const rows = await tx.$queryRaw<
              Array<{ pid: number }>
            >`SELECT pid FROM pg_locks WHERE NOT granted AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`;
            expect(rows.length).toBeGreaterThan(0);
          },
          { timeout: 20_000 },
        );
        await first.end("SIGKILL");
      },
      { timeout: 30_000 },
    );
    const written = async () =>
      (await stored(workspaceId)).log.filter(
        ({ conversationId, kind }) => conversationId === target && kind !== "step",
      );
    await expect(written()).resolves.toHaveLength(1);

    const second = await startWorkerProcess();
    await entered.promise;
    await expect(written()).resolves.toHaveLength(2);
    await second.end("SIGKILL");
    await unrestricted((tx) => tx.$executeRaw`DROP FUNCTION checkpoint() CASCADE`);

    await startWorkerProcess();
    await complete(3);
    const { log } = await stored(workspaceId);
    expect(log.filter(({ kind }) => kind === "result")).toHaveLength(1);
    await expect(written()).resolves.toMatchObject([
      { content: { text: "Task about May" } },
      { kind: "question", content: { text: "June is ready.", by: agentId, for: owner.id } },
    ]);
  },
);
