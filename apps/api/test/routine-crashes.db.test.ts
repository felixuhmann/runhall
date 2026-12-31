import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vite-plus/test";
import { db, modelServer, stored, unrestricted } from "./harness.ts";
import {
  addRoutine,
  askToComeBack,
  bringForward,
  makeDue,
  office,
  routineOf,
  untilLast,
} from "./routines.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

const lastLook = async () => (await db.installation.findFirstOrThrow()).clockAt?.getTime() ?? 0;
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
    /** The runs, threads, jobs and answers that there are for this routine. */
    const count = async () => {
      const { log } = await stored(at.workspaceId);
      const runs = await unrestricted((tx) => tx.routineRun.findMany({ where: { routineId: id } }));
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
    };

    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN PERFORM pg_advisory_xact_lock(4800); RETURN NEW; END $$`;
      await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON routine_run FOR EACH ROW EXECUTE FUNCTION checkpoint()`;
    });
    const dueAt = isBack ? await bringForward(id) : await makeDue(id);
    const asking = Promise.withResolvers<void>();
    modelServer.holdNext(
      ({ messages }) => JSON.stringify(messages.at(-1)).includes(words),
      () => {
        asking.resolve();
        return Promise.withResolvers<void>().promise;
      },
    );
    const second = await db.$transaction(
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
        // Another one looks at the same time while the first is about to commit. It leaves the routine
        // alone, or waits for the thread in which the first is about to begin.
        const before = Date.now();
        const other = await startWorkerProcess();
        const looked = isBack
          ? async () => (await waiting()) === 2
          : async () => (await lastLook()) > before;
        await vi.waitFor(async () => expect(await looked()).toBe(true), { timeout: 20_000 });
        await expect(count()).resolves.toEqual({ runs: 0, threads: 0, answers: 0 });
        await first.end("SIGKILL");
        return other;
      },
      { timeout: 60_000 },
    );
    await unrestricted((tx) => tx.$executeRaw`DROP FUNCTION checkpoint() CASCADE`);

    // The other one starts it, and dies while it asks the model.
    await asking.promise;
    await second.end("SIGKILL");
    await expect(count()).resolves.toEqual({ runs: 1, threads: 1, answers: 0 });

    await Promise.all([startWorkerProcess(), startWorkerProcess()]);
    const run = await untilLast(at.mira, at, id, "done");
    expect(run).toMatchObject({ dueAt, startedBy: "time" });
    await expect(count()).resolves.toEqual({ runs: 1, threads: 1, answers: 1 });
    const { runs, state } = await routineOf(at.mira, at, id);
    expect({ runs: runs.length, state }).toEqual({ runs: 1, state: isBack ? "finished" : "on" });
  },
);
