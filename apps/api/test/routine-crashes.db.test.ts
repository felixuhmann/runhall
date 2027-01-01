import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vite-plus/test";
import { aliasOf } from "../src/modules/connections/connected-tools.rules.ts";
import { addIssue, db, modelServer, stored, unrestricted } from "./harness.ts";
import {
  addRoutine,
  askToComeBack,
  bringForward,
  connectMail,
  makeDue,
  office,
  routineOf,
  untilLast,
} from "./routines.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

const lastLook = async () => (await db.installation.findFirstOrThrow()).clockAt?.getTime() ?? 0;
/** How much happened that no worker has looked at yet. */
const noted = (workspaceId: string) =>
  unrestricted((tx) => tx.happening.count({ where: { workspaceId } }));
/** The runs, threads, jobs and answers that there are for this routine. */
async function count(workspaceId: string, routineId: string) {
  const { log } = await stored(workspaceId);
  const runs = await unrestricted((tx) => tx.routineRun.findMany({ where: { routineId } }));
  const threads = new Set(
    log.flatMap(({ kind, conversationId }) => (kind === "routine" ? [conversationId] : [])),
  );
  return {
    runs: runs.length,
    threads: threads.size,
    // Not those from before it came back.
    answers: log.filter(
      (it) => it.kind === "step" && runs.some(({ id: runId }) => runId === it.runId),
    ).length,
  };
}

/** Every worker that writes a start of a routine now waits, until `free` or whoever holds the lock ends. */
async function stopAtStarts() {
  await unrestricted(async (tx) => {
    await tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock(4800); RETURN NEW; END $$`;
    await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON routine_run
      FOR EACH ROW EXECUTE FUNCTION checkpoint()`;
  });
  return () => unrestricted((tx) => tx.$executeRaw`DROP FUNCTION checkpoint() CASCADE`);
}

/** Holds the model once it is asked this, and says when that is. */
function holdForGood(words: string) {
  const asking = Promise.withResolvers<void>();
  modelServer.holdNext(
    ({ messages }) => JSON.stringify(messages.at(-1)).includes(words),
    () => {
      asking.resolve();
      return Promise.withResolvers<void>().promise;
    },
  );
  return asking.promise;
}

/** Kills a worker that is about to commit, while another one looks. Returns the other one. */
const killAtCommit = (looked: (since: number) => Promise<boolean>, before: () => Promise<void>) =>
  db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(4800)`;
      const first = await startWorkerProcess();
      await vi.waitFor(
        async () => {
          const rows = await tx.$queryRaw<Array<{ pid: number }>>`
            SELECT pid FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`;
          expect(rows).toHaveLength(1);
        },
        { timeout: 20_000 },
      );
      const since = Date.now();
      const other = await startWorkerProcess();
      await vi.waitFor(async () => expect(await looked(since)).toBe(true), { timeout: 20_000 });
      await before();
      await first.end("SIGKILL");
      return other;
    },
    { timeout: 60_000 },
  );

/** How many wait for a lock in this database. */
async function waiting() {
  const [{ count }] = await unrestricted(
    (tx) => tx.$queryRaw<[{ count: number }]>`
      SELECT count(*)::int AS "count" FROM pg_stat_activity
      WHERE "datname" = current_database() AND "wait_event_type" = 'Lock'`,
  );
  return count;
}

it.each(["a new thread", "the thread that asked"])(
  "starts a routine in %s once for each time when workers die before and after they commit it",
  { timeout: 120_000 },
  async (place) => {
    const isBack = place !== "a new thread";
    const at = await office();
    const words = `Crash ${randomUUID()}.`;
    const setup = await startWorkerProcess();
    const id = isBack
      ? (await askToComeBack(at.mira, at, { instruction: words })).id
      : await addRoutine(at.mira, at, { instruction: words });
    await setup.end("SIGTERM");
    await noticeLostWorkersAfter(3);
    const free = await stopAtStarts();
    const dueAt = isBack ? await bringForward(id) : await makeDue(id);
    const asked = holdForGood(words);
    // The other one leaves the routine alone, or waits for the thread in which the first is about to begin.
    const second = await killAtCommit(
      async (since) => (isBack ? (await waiting()) === 2 : (await lastLook()) > since),
      () => expect(count(at.workspaceId, id)).resolves.toEqual({ runs: 0, threads: 0, answers: 0 }),
    );
    await free();

    // The other one starts it, and dies while it asks the model.
    await asked;
    await second.end("SIGKILL");
    await expect(count(at.workspaceId, id)).resolves.toEqual({ runs: 1, threads: 1, answers: 0 });

    await Promise.all([startWorkerProcess(), startWorkerProcess()]);
    const run = await untilLast(at.mira, at, id, "done");
    expect(run).toMatchObject({ dueAt, startedBy: "time" });
    await expect(count(at.workspaceId, id)).resolves.toEqual({ runs: 1, threads: 1, answers: 1 });
    const { runs, state } = await routineOf(at.mira, at, id);
    expect({ runs: runs.length, state }).toEqual({ runs: 1, state: isBack ? "finished" : "on" });
  },
);

it(
  "starts a routine once for each event when workers die before and after they commit it",
  { timeout: 120_000 },
  async () => {
    const at = await office();
    const words = `Crash ${randomUUID()}.`;
    const setup = await startWorkerProcess();
    const id = await addRoutine(at.mira, at, {
      instruction: words,
      when: [{ on: "event", event: "issue_added", only: {} }],
    });
    await setup.end("SIGTERM");
    await noticeLostWorkersAfter(3);
    // Nobody works now, and what happened is saved with the issue.
    await addIssue(at.jay, at.workspaceId);
    await expect(noted(at.workspaceId)).resolves.toBe(1);

    const free = await stopAtStarts();
    const asked = holdForGood(words);
    const second = await killAtCommit(
      async (since) => (await lastLook()) > since,
      async () => {
        await expect(noted(at.workspaceId)).resolves.toBe(1);
        await expect(count(at.workspaceId, id)).resolves.toEqual({
          runs: 0,
          threads: 0,
          answers: 0,
        });
      },
    );
    await free();
    await asked;
    await second.end("SIGKILL");
    await expect(noted(at.workspaceId)).resolves.toBe(0);
    await expect(count(at.workspaceId, id)).resolves.toEqual({ runs: 1, threads: 1, answers: 0 });

    await Promise.all([startWorkerProcess(), startWorkerProcess()]);
    await expect(untilLast(at.mira, at, id, "done")).resolves.toMatchObject({
      startedBy: "event",
      happened: { event: "issue_added", by: "Jay" },
    });
    await expect(count(at.workspaceId, id)).resolves.toEqual({ runs: 1, threads: 1, answers: 1 });
  },
);

it(
  "starts a routine once for something new when a worker dies between looking and starting",
  { timeout: 120_000 },
  async () => {
    const at = await office();
    const { server, fill, sent } = await connectMail(at.mira, at);
    const mailbox = fill({ id: "mail-1", from: "Ada", subject: "Invoice" });
    const words = `Crash ${randomUUID()}.`;
    const setup = await startWorkerProcess();
    const tool = aliasOf(server.serverId, "read");
    const id = await addRoutine(at.mira, at, {
      instruction: words,
      when: [{ on: "change", tool, input: { subject: "Invoice" }, every: 15 }],
    });
    await setup.end("SIGTERM");
    await noticeLostWorkersAfter(3);
    mailbox.messages.unshift({ id: "mail-2", from: "Ada", subject: "Reminder" });
    const watch = () =>
      unrestricted((tx) => tx.routineWatch.findFirstOrThrow({ where: { routineId: id } }));
    const comesToLook = () =>
      unrestricted((tx) =>
        tx.routineWatch.updateMany({ where: { routineId: id }, data: { nextAt: new Date(0) } }),
      );
    const { seen } = await watch();
    await comesToLook();

    const free = await stopAtStarts();
    const asked = holdForGood(words);
    const second = await killAtCommit(
      async (since) => (await lastLook()) > since,
      () => expect(count(at.workspaceId, id)).resolves.toEqual({ runs: 0, threads: 0, answers: 0 }),
    );
    await free();
    // The first one had looked, and that is as if it never had. The other waits 15 minutes for it.
    const left = await watch();
    expect(left.seen).toEqual(seen);
    expect(left.nextAt.getTime()).toBeGreaterThan(Date.now());
    expect(sent()).toBe(3);
    await comesToLook();
    await asked;
    await second.end("SIGKILL");
    await expect(count(at.workspaceId, id)).resolves.toEqual({ runs: 1, threads: 1, answers: 0 });

    await Promise.all([startWorkerProcess(), startWorkerProcess()]);
    await expect(untilLast(at.mira, at, id, "done")).resolves.toMatchObject({
      startedBy: "change",
      news: 1,
    });
    await comesToLook();
    await vi.waitFor(async () => expect((await watch()).seen).not.toEqual(seen));
    await vi.waitFor(() => expect(sent()).toBe(5), { timeout: 20_000 });
    await expect(count(at.workspaceId, id)).resolves.toEqual({ runs: 1, threads: 1, answers: 1 });
  },
);
