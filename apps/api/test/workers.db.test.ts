import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  holdAfter,
  addPage,
  askNew,
  found,
  modelServer,
  person,
  pickModel,
  requestsAbout,
  say,
  stored,
  unrestricted,
  untilRun,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { creating, doing, later } from "./learning-harness.ts";
import { MODEL_KEY } from "./model-server.ts";
import { addAgent, unique } from "./skill-harness.ts";
import { shop, teach } from "./teaching.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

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

const searchFor = (query: string) => ({ name: "search_pages", input: { query } });

const jobs = () => unrestricted((tx) => tx.$queryRaw`SELECT to_jsonb(job) FROM pgboss.job`);

/** Of the jobs of a workspace in one queue, what pg-boss kept of why they failed. */
const failuresIn = async (queue: string, workspaceId: string) => {
  const rows = await unrestricted(
    (tx) => tx.$queryRaw<Array<{ output: string }>>`
      SELECT output::text FROM pgboss.job
      WHERE name = ${queue} AND data->>'workspaceId' = ${workspaceId} AND output IS NOT NULL`,
  );
  return rows.map(({ output }) => output).join("\n");
};

describe("a worker process", () => {
  it(
    "cannot write a run that another one took while it was frozen",
    { timeout: 60_000 },
    async () => {
      const [workspaceId, other] = [await found(owner), await found(owner)];
      await pickModel(owner, workspaceId, "steps-6");
      await pickModel(owner, other, "steps-0");
      await noticeLostWorkersAfter(3);
      const frozen = await startWorkerProcess();
      const question = "Who answers in " + workspaceId;
      const held = holdAfter(question, "step 2");
      const target = await askNew(owner, workspaceId, question);
      await held.entered;
      await frozen.freezeAtRest();
      const second = await startWorkerProcess();
      const complete = await untilRun(owner, target, "complete", 45_000);
      const before = await stored(workspaceId);

      // Only the woken worker is left to answer this, after the reply it was waiting for.
      await second.end("SIGKILL");
      held.release();
      frozen.wake();
      await untilRun(owner, await askNew(owner, other, "Who is awake?"), "complete");
      await expect(stored(workspaceId)).resolves.toEqual(before);
      expect(complete.events).toHaveLength(8);
      // Nobody knows what the request cost that the frozen worker was waiting for.
      expect(complete.run.used?.isAtLeast).toBe(true);
      expect(before.usage).toMatchObject([{ tokensIn: 7 * 20, tokensOut: 7 * 5 }]);
      const claims = await claimsOf(workspaceId);
      expect(new Set(claims)).toEqual(new Set([1, 2]));
      expect(claims).toEqual(claims.toSorted((one, next) => Number(one) - Number(next)));
    },
  );

  it("hands its runs over at once when it is told to stop", { timeout: 60_000 }, async () => {
    const workspaceId = await found(owner);
    await pickModel(owner, workspaceId, "steps-6");
    // Nothing else would find the runs before the test ends.
    await noticeLostWorkersAfter(3600);
    const first = await startWorkerProcess();
    const questions = ["One", "Two", "Three", "Four"].map((it) => `${it} in ${workspaceId}`);
    const held = questions.map((question) => holdAfter(question, "step 1"));
    const targets = await Promise.all(
      questions.map((question) => askNew(owner, workspaceId, question)),
    );
    await Promise.all(held.map(({ entered }) => entered));
    await expect(first.end("SIGTERM")).resolves.toBe(0);
    await startWorkerProcess();
    await Promise.all(targets.map((target) => untilRun(owner, target, "complete")));
    const { runs } = await stored(workspaceId);
    expect(runs.map(({ claim }) => claim)).toEqual([2, 2, 2, 2]);
  });

  it("leaves a look back that it began to another one", { timeout: 60_000 }, async () => {
    const workspaceId = await found(owner);
    const model = await pickModel(owner, workspaceId, "learner");
    const agentId = await addAgent(owner, workspaceId, model);
    const name = unique();
    await noticeLostWorkersAfter(3);
    const first = await startWorkerProcess();
    const target = await askNew(
      owner,
      workspaceId,
      doing(...Array.from({ length: 10 }, (_, page) => searchFor(`figures ${page}`))) +
        later(creating(name, "Go")),
      agentId,
    );
    await untilRun(owner, target, "complete");
    const lookBacks = () =>
      requestsAbout(name).filter(({ body }) =>
        JSON.stringify(body).includes("Look back at the thread above."),
      );
    const { promise, resolve } = Promise.withResolvers<void>();
    modelServer.holdNext(
      ({ messages }) => JSON.stringify(messages).includes("Look back at the thread above."),
      () => promise,
    );
    // As if the thread had been quiet long enough.
    await expect(
      unrestricted(
        (tx) =>
          tx.$executeRaw`UPDATE pgboss.job SET start_after = now() WHERE name = 'look-backs' AND state = 'created'`,
      ),
    ).resolves.toBe(1);
    await vi.waitFor(() => expect(lookBacks()).toHaveLength(1), { timeout: 30_000 });
    await first.end("SIGKILL");
    resolve();
    await expect(stored(workspaceId)).resolves.toMatchObject({ skills: [] });
    await startWorkerProcess();
    await vi.waitFor(
      async () => expect((await stored(workspaceId)).skills.map((it) => it.name)).toEqual([name]),
      { timeout: 45_000 },
    );
    const { log } = await stored(workspaceId);
    expect(log.filter(({ kind }) => kind === "learned")).toHaveLength(1);
    expect(lookBacks()).toHaveLength(2);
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
      { timeout: 30_000 },
    );
    // As if four more tries had failed.
    await vi.waitFor(
      async () => {
        const changed = await unrestricted(
          (tx) => tx.$executeRaw`
            UPDATE pgboss.job SET retry_count = 5
            WHERE singleton_key LIKE ${"%" + target.conversationId} AND state = 'retry'`,
        );
        expect(changed).toBe(1);
      },
      { timeout: 30_000 },
    );
    const { run } = await untilRun(owner, target, "paused");
    await unrestricted((tx) => tx.$executeRaw`ALTER TABLE event DROP CONSTRAINT quotes`);
    expect(run.reason).toBe("worker_lost");
    await say(owner, target, "Zanzibar once more");
    await untilRun(owner, target, "complete");

    await pickModel(owner, workspaceId, "notes-15-within-1700", {
      key: MODEL_KEY,
      contextWindow: 1700,
    });
    const long = await askNew(owner, workspaceId, question);
    await say(owner, long, "And Zanzibar");
    const { events } = await untilRun(owner, long, "complete");
    expect(events.map(({ kind }) => kind)).toEqual(expect.arrayContaining(["message", "summary"]));

    await worker.end("SIGTERM");
    expect(worker.printed()).toContain("Working on a run failed");
    for (const text of [worker.printed(), failed, JSON.stringify(await jobs())]) {
      expect(text).not.toMatch(
        /Zanzibar|Quillfeather|sk-scripted|Answer from our pages|Took everything|violates check constraint/u,
      );
    }
  });

  it("queues nothing private when work beside a run fails", async () => {
    const secret = "Quillfeather";
    const worker = await startWorkerProcess();

    // PostgreSQL quotes the text that it cannot read as a number.
    await unrestricted(async (tx) => {
      await tx.$executeRaw`ALTER TABLE event ADD CONSTRAINT quotes CHECK (kind <> 'results' OR content::text::int > 0) NOT VALID`;
      await tx.$executeRaw`ALTER TABLE recording ADD CONSTRAINT quotes CHECK (draft::text::int > 0) NOT VALID`;
      await tx.$executeRaw`ALTER TABLE skill_version ADD CONSTRAINT quotes CHECK (body::int > 0) NOT VALID`;
    });

    const tasks = await found(owner);
    const teammate = await pickModel(owner, tasks, "teammate");
    const handOver = { name: "delegate", input: { tasks: [{ title: secret, task: secret }] } };
    const asked = `Calls: ${JSON.stringify([handOver])}`;
    await askNew(owner, tasks, asked, await addAgent(owner, tasks, teammate));

    const lessons = await found(owner);
    const learner = await pickModel(owner, lessons, "learner");
    const longWork = doing(...Array.from({ length: 10 }, (_, page) => searchFor(`page ${page}`)));
    const thread = await askNew(
      owner,
      lessons,
      longWork + later(creating(unique(), secret)),
      await addAgent(owner, lessons, learner),
    );
    await untilRun(owner, thread, "complete");
    // As if the thread had been quiet long enough.
    await unrestricted(
      (tx) => tx.$executeRaw`UPDATE pgboss.job SET start_after = now() WHERE name = 'look-backs'`,
    );

    const place = await shop();
    await untilRun(place.owner, place.thread, "complete");
    await teach(place, secret);

    for (const [queue, workspaceId, printed] of [
      ["threads", tasks, "Delivering a thread update failed"],
      ["look-backs", lessons, "Looking back failed"],
      ["drafts", place.workspaceId, "Writing a draft failed"],
    ] as const) {
      // The queue keeps why a try failed only until the next one ends.
      const failure = await vi.waitFor(
        async () => {
          const text = await failuresIn(queue, workspaceId);
          expect(text).toContain('"Failed"');
          return text;
        },
        { timeout: 30_000 },
      );
      expect.soft(failure, queue).not.toMatch(/Quillfeather|invalid input syntax/u);
      expect(worker.printed()).toContain(printed);
    }
    expect(JSON.stringify(await jobs())).not.toContain(secret);
    expect(worker.printed()).not.toContain(secret);
  });
});
