import { randomInt } from "node:crypto";
import { beforeAll, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import {
  askNew,
  found,
  modelServer,
  person,
  pickModel,
  say,
  setBudget,
  stored,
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
    const before = modelServer.requests.length;
    const startedAt = Date.now();
    const targets = await Promise.all(
      Array.from({ length: RUNS }, (_, index) => askNew(owner, workspaceId, `Question ${index}.`)),
    );
    const isOpen = async () =>
      (await stored(workspaceId)).runs.some(
        ({ status }) => status === "queued" || status === "running",
      );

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
      // The oldest is the one most likely to have runs.
      await workers.shift()?.end("SIGKILL");
      kills += 1;
      if (kills === 1) {
        await interrupt();
      }
      workers.push(await startWorkerProcess());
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
    expect(usage).toMatchObject([{ tokens: saved * 25 }]);
    expect([lost, repeated, disordered]).toEqual([new Set(), new Set(), new Set()]);
  },
);
