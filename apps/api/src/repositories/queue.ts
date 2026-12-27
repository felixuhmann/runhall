import type { Transaction } from "@company/db";
import { fromPrisma, PgBoss } from "pg-boss";
import type { ConstructorOptions } from "pg-boss";
import { TASKS_AT_ONCE } from "../domain/limits.ts";

const QUEUE = "ask";
const THREADS = "threads";
const LOOK_BACKS = "look-backs";
export type ThreadJob = { workspaceId: string; conversationId: string; kind: "deliver" };
/** Seconds until a job that another worker lost or gave back is noticed. */
const POLL_SECONDS = 2;

/**
 * Which run to work on. The thread decides as whom, so a job never names a person and never holds
 * what someone asked.
 */
export interface Job {
  workspaceId: string;
  conversationId: string;
  runId: string;
}

/** A job as a worker gets it. Each worker that gets the same one again has a higher attempt. */
export interface LookBack extends Job {
  attempt: number;
}
export interface Delivery extends LookBack {
  jobId: string;
}

/** `claim` is the last one the run had, because a new job counts its own attempts from zero. */
type StoredJob = Job & { claim: number };

export type Queue = ReturnType<typeof openQueue>;

/** The migration created the queue and its settings. The role used here may only read and write rows. */
export function openQueue(connectionString: string, onError: (error: Error) => void) {
  const connect = (options: ConstructorOptions) => {
    const boss = new PgBoss({
      connectionString,
      options: "-c role=company_app",
      migrate: false,
      createSchema: false,
      schedule: false,
      registerInstance: false,
      reindex: false,
      monitorVacuum: false,
      ...options,
    });
    boss.on("error", onError);
    return boss;
  };

  let sender: Promise<PgBoss> | undefined;
  /** pg-boss reads its queues on a connection of its own, because Prisma cannot read their types. */
  const startSender = async () => {
    const boss = connect({ max: 1, supervise: false });
    try {
      return await boss.start();
    } catch (error) {
      sender = undefined;
      throw error;
    }
  };

  return {
    /** Await this before the transaction that adds a job, so that it does not wait inside. */
    ready: () => (sender ??= startSender()),

    /** Saved and rolled back with everything else in the transaction. */
    add: async (tx: Transaction, job: StoredJob, jobId: string, group?: string) => {
      const boss = await (sender ??= startSender());
      const id = await boss.send(QUEUE, job, {
        db: fromPrisma(tx),
        id: jobId,
        ...(group && { group: { id: job.workspaceId + " " + group } }),
        singletonKey: job.workspaceId + " " + job.conversationId,
      });
      if (id === null) {
        throw new Error("The queue did not take the job");
      }
    },

    addThreadJob: async (tx: Transaction, job: ThreadJob) => {
      const boss = await (sender ??= startSender());
      if (!(await boss.send(THREADS, job, { db: fromPrisma(tx) }))) {
        throw new Error("The queue did not take the thread job");
      }
    },

    addLookBack: async (tx: Transaction, job: Job, delay: number) => {
      const boss = await (sender ??= startSender());
      if (!(await boss.send(LOOK_BACKS, job, { db: fromPrisma(tx), startAfter: delay / 1000 }))) {
        throw new Error("The queue did not take the look back");
      }
    },

    /**
     * Hands jobs to `work` until the returned function is called. A job whose `work` throws, or
     * whose worker stops or disappears, goes to another worker. The signal aborts when this one
     * has to let go.
     */
    work: async (
      atOnce: { runs: number; lookBacks: number },
      work: (job: Delivery, signal: AbortSignal) => Promise<void>,
      onThread: (job: ThreadJob) => Promise<void>,
      onLookBack: (job: LookBack, signal: AbortSignal) => Promise<void>,
    ) => {
      const boss = connect({
        max: 4,
        useListenNotify: true,
        superviseIntervalSeconds: POLL_SECONDS,
        monitorIntervalSeconds: POLL_SECONDS,
      });
      await boss.start();
      const active = new Set<Promise<void>>();
      const track = async (working: Promise<void>) => {
        active.add(working);
        await working.finally(() => active.delete(working));
      };
      const polling = {
        pollingIntervalSeconds: POLL_SECONDS,
        notifyPollingIntervalSeconds: POLL_SECONDS,
      };
      await boss.work<ThreadJob>(THREADS, { ...polling, localConcurrency: 2 }, async ([job]) => {
        if (job) {
          await track(onThread(job.data));
        }
      });
      await boss.work<Job>(
        LOOK_BACKS,
        { ...polling, localConcurrency: atOnce.lookBacks },
        async ([job]) => {
          if (job) {
            await track(onLookBack({ ...job.data, attempt: job.retryCount + 1 }, job.signal));
          }
        },
      );
      await boss.work<StoredJob>(
        QUEUE,
        {
          localConcurrency: atOnce.runs,
          groupConcurrency: TASKS_AT_ONCE,
          ...polling,
        },
        async ([job]) => {
          if (job) {
            const { claim, ...data } = job.data;
            const working = work(
              { ...data, jobId: job.id, attempt: claim + job.retryCount + 1 },
              job.signal,
            );
            await track(working);
          }
        },
      );
      return async () => {
        await boss.stop({ graceful: false });
        await Promise.allSettled(active);
      };
    },

    close: async () => {
      await (await sender)?.stop();
    },
  };
}
