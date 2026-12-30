import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vite-plus/test";
import { db, modelServer, stored, unrestricted } from "./harness.ts";
import { addRoutine, makeDue, office, routineOf, untilLast } from "./routines.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

const lastLook = async () => (await db.installation.findFirstOrThrow()).clockAt?.getTime() ?? 0;

it(
  "starts a routine once for each time when workers die before and after they commit it",
  { timeout: 120_000 },
  async () => {
    const at = await office();
    const words = `Crash ${randomUUID()}.`;
    const setup = await startWorkerProcess();
    const id = await addRoutine(at.mira, at, { instruction: words });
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
        answers: log.filter((it) => it.kind === "step" && threads.has(it.conversationId)).length,
      };
    };

    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN PERFORM pg_advisory_xact_lock(4800); RETURN NEW; END $$`;
      await tx.$executeRaw`CREATE TRIGGER checkpoint BEFORE INSERT ON routine_run FOR EACH ROW EXECUTE FUNCTION checkpoint()`;
    });
    const dueAt = await makeDue(id);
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
        // Another one looks at the same time while the first is about to commit, and leaves it alone.
        const before = Date.now();
        const other = await startWorkerProcess();
        await vi.waitFor(async () => expect(await lastLook()).toBeGreaterThan(before), {
          timeout: 20_000,
        });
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
    expect((await routineOf(at.mira, at, id)).runs).toHaveLength(1);
  },
);
