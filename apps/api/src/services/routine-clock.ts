import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { isOver } from "../domain/routine.ts";
import type { Database, Reader } from "../repositories/database.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { logFailure } from "./failure-log.ts";
import { enterAs } from "./gate.ts";
import { beginRun, holdPlace, nextOf } from "./routines.ts";

const LOOK_MS = 10_000;
const HEALTH_MS = 5000;

/** Whether its time brings a run. Otherwise the time passes. */
async function begins(
  { routines, threads }: WorkspaceRecords,
  routineId: string,
  reader: Reader,
): Promise<boolean> {
  // Two runs of a routine never stand side by side.
  const [last] = await routines.runs(routineId, 1);
  if ((last && !isOver(last.state)) || (await routines.workingIn(routineId)).length > 0) {
    return false;
  }
  // Nobody works for a person who can no longer use the agent.
  return (
    !("agentId" in reader) ||
    !reader.privateTo ||
    (await threads.people(reader.agentId)).some(({ userId }) => userId === reader.privateTo)
  );
}

/**
 * Its run, the job of that run and its next time commit together. While other work goes on in the
 * thread where it answers, the time stays due, and the next look comes back to it.
 */
async function startOne(
  database: Database,
  { workspaceId, id }: { workspaceId: string; id: string },
  at: Date,
) {
  const reader = await database.routineReader(workspaceId, id);
  if (!reader) {
    return;
  }
  await enterAs(database, workspaceId, reader, async ({ records }) => {
    const { routines } = records;
    const { answersIn, isBusy } = await holdPlace(records, id);
    const routine = await routines.lockDue(id, at);
    if (!routine || routine.answersIn !== answersIn) {
      return;
    }
    const { nextAt: dueAt } = routine;
    const isBegun = await begins(records, id, reader);
    if (isBegun && isBusy) {
      return;
    }
    const runsLeft = isBegun && routine.runsLeft ? routine.runsLeft - 1 : routine.runsLeft;
    const left = { ...routine, runsLeft };
    const nextAt = await nextOf(records, left, at, isBegun ? dueAt : undefined);
    if (isBegun) {
      const isLast = nextAt === null;
      await beginRun(records, routine, { id: randomUUID(), dueAt, startedBy: "time", isLast });
    }
    await routines.change(id, { runsLeft, nextAt, state: nextAt ? "on" : "finished" });
  });
}

/** Starts what is due at this moment. Any number of workers can do it at once. */
export async function lookAtClock(database: Database, at: Date) {
  await database.queue.ready();
  for (const due of await database.dueRoutines(at)) {
    await startOne(database, due, at).catch((error: unknown) => {
      logFailure("Starting a routine failed", error);
    });
  }
  await database.keepClock(at);
}

/** Looks every ten seconds. Returns how to stop. */
export function watchClock(database: Database): () => Promise<void> {
  const stopping = new AbortController();
  const { signal } = stopping;
  const work = async () => {
    while (!signal.aborted) {
      await lookAtClock(database, new Date()).catch((error: unknown) => {
        logFailure("Looking which routines are due failed", error);
      });
      await sleep(LOOK_MS, undefined, { signal }).catch(() => undefined);
    }
  };
  const working = work();
  return () => {
    stopping.abort();
    return working;
  };
}

/** Anyone can ask as often as they like, so everyone hears the same answer for five seconds. */
export function healthOf(database: Database) {
  const read = async () => ({ clockAt: (await database.clockAt())?.toISOString() ?? null });
  let last: { answer: ReturnType<typeof read>; until: number } | undefined;
  return () => {
    if (!last || last.until <= performance.now()) {
      last = { answer: read(), until: performance.now() + HEALTH_MS };
    }
    return last.answer;
  };
}
