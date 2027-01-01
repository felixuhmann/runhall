import { fromPrisma, PgBoss } from "pg-boss";
import type {
  ConstructorOptions,
  Job as Delivered,
  PrismaTransactionLike as Transaction,
} from "pg-boss";

const QUEUE = "ask";
const THREADS = "threads";
const LOOK_BACKS = "look-backs";
interface Thread {
  workspaceId: string;
  conversationId: string;
}
export type HandBack = Thread & { kind: "hand_back"; by: string; id: string };
export type ThreadJob = (Thread & { kind: "deliver" }) | HandBack;
const WAKE_QUEUE = "wake";
/** One request of a person to wake a computer. The agent can have another computer by the time a worker reads it. */
export interface Wake {
  workspaceId: string;
  agentId: string;
  /** Null for the computer of a public agent. */
  userId: string | null;
  id: string;
  /** Tells it apart from later requests for the same computer. */
  askedAt: string;
}
const ENDINGS = "end_commands";
/** The commands of runs that were stopped, and where the computer they went to answers. */
export interface Ending {
  computerId: string;
  port: number;
  runIds: Array<string>;
}
const DRAFTS = "drafts";
/** Which recording to write a draft from, and for whom. `attempt` is what its row says. */
export interface DraftJob {
  workspaceId: string;
  userId: string;
  recordingId: string;
  attempt: string;
}
/** For work that nobody waits for. Among all others the oldest comes first. */
const AFTER_PEOPLE = -1;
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
export type Listener = Awaited<ReturnType<Queue["listen"]>>;

const connecting =
  (connectionString: string, onError: (error: Error) => void) => (options: ConstructorOptions) => {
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
type Connect = ReturnType<typeof connecting>;

/**
 * Takes jobs of all queues until `stop`. A job whose `work` throws, or whose worker stops or
 * disappears, goes to another worker. The signal aborts when this one has to let go.
 */
async function listen(connect: Connect) {
  const boss = connect({
    max: 4,
    useListenNotify: true,
    superviseIntervalSeconds: POLL_SECONDS,
    monitorIntervalSeconds: POLL_SECONDS,
  });
  await boss.start();
  const active = new Set<Promise<void>>();
  const take = async <Data extends object>(
    queue: string,
    concurrency: number,
    handle: (job: Delivered<Data>) => Promise<void>,
  ) => {
    await boss.work<Data>(
      queue,
      {
        localConcurrency: concurrency,
        groupConcurrency: TASKS_AT_ONCE,
        pollingIntervalSeconds: POLL_SECONDS,
        notifyPollingIntervalSeconds: POLL_SECONDS,
      },
      async ([job]) => {
        if (job) {
          const working = handle(job);
          active.add(working);
          await working.finally(() => active.delete(working));
        }
      },
    );
  };
  return {
    runs: (concurrency: number, work: (job: Delivery, signal: AbortSignal) => Promise<void>) =>
      take<StoredJob>(QUEUE, concurrency, ({ id, data, retryCount, signal }) => {
        const { claim, ...job } = data;
        return work({ ...job, jobId: id, attempt: claim + retryCount + 1 }, signal);
      }),
    threads: (work: (job: ThreadJob) => Promise<void>) =>
      take<ThreadJob>(THREADS, 2, ({ data }) => work(data)),
    lookBacks: (concurrency: number, work: (job: LookBack, signal: AbortSignal) => Promise<void>) =>
      take<Job>(LOOK_BACKS, concurrency, ({ data, retryCount, signal }) =>
        work({ ...data, attempt: retryCount + 1 }, signal),
      ),
    /** Computers that a person asked to wake up. */
    wakes: (concurrency: number, work: (wake: Wake, signal: AbortSignal) => Promise<void>) =>
      take<Wake>(WAKE_QUEUE, concurrency, ({ data, signal }) => work(data, signal)),
    endings: (concurrency: number, work: (ending: Ending, signal: AbortSignal) => Promise<void>) =>
      take<Ending>(ENDINGS, concurrency, ({ data, signal }) => work(data, signal)),
    drafts: (concurrency: number, work: (job: DraftJob, signal: AbortSignal) => Promise<void>) =>
      take<DraftJob>(DRAFTS, concurrency, ({ data, signal }) => work(data, signal)),
    stop: async () => {
      await boss.stop({ graceful: false });
      await Promise.allSettled(active);
    },
  };
}

/** The migration created the queue and its settings. The role used here may only read and write rows. */
export function openQueue(connectionString: string, onError: (error: Error) => void) {
  const connect = connecting(connectionString, onError);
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
    add: async (
      tx: Transaction,
      job: StoredJob,
      jobId: string,
      {
        group,
        isUnwatched = false,
      }: { group?: string | undefined; isUnwatched?: boolean | undefined } = {},
    ) => {
      const boss = await (sender ??= startSender());
      const id = await boss.send(QUEUE, job, {
        db: fromPrisma(tx),
        id: jobId,
        ...(isUnwatched && { priority: AFTER_PEOPLE }),
        ...(group && { group: { id: job.workspaceId + " " + group } }),
        singletonKey: job.workspaceId + " " + job.conversationId,
      });
      if (id === null) {
        throw new Error("The queue did not take the job");
      }
    },

    addThreadJob: async (tx: Transaction, job: ThreadJob, startAfter?: Date) => {
      const boss = await (sender ??= startSender());
      const id = await boss.send(THREADS, job, {
        db: fromPrisma(tx),
        ...(job.kind === "hand_back" && { id: job.id }),
        ...(startAfter && { startAfter }),
      });
      // Repeating a takeover keeps its existing timer.
      if (!id && job.kind !== "hand_back") {
        throw new Error("The queue did not take the thread job");
      }
    },

    /** Only the first of a hand-back and its timer may answer the cards. A late timer
     * must never answer a request opened after that hand-back. */
    removeHandBack: async (tx: Transaction, id: string) => {
      const boss = await (sender ??= startSender());
      return (await boss.deleteJob(THREADS, id, { db: fromPrisma(tx) })).affected > 0;
    },

    addLookBack: async (tx: Transaction, job: Job, delay: number) => {
      const boss = await (sender ??= startSender());
      if (!(await boss.send(LOOK_BACKS, job, { db: fromPrisma(tx), startAfter: delay / 1000 }))) {
        throw new Error("The queue did not take the look back");
      }
    },

    listen: () => listen(connect),

    /** Whoever asks makes sure that a computer has one job at a time. */
    addWake: async (tx: Transaction, wake: Wake) => {
      const boss = await (sender ??= startSender());
      await boss.send(WAKE_QUEUE, wake, { db: fromPrisma(tx) });
    },

    addEnding: async (tx: Transaction, ending: Ending) => {
      const boss = await (sender ??= startSender());
      await boss.send(ENDINGS, ending, { db: fromPrisma(tx) });
    },

    addDraft: async (tx: Transaction, job: DraftJob) => {
      const boss = await (sender ??= startSender());
      if (!(await boss.send(DRAFTS, job, { db: fromPrisma(tx) }))) {
        throw new Error("The queue did not take the draft");
      }
    },

    close: async () => {
      await (await sender)?.stop();
    },
  };
}

/** Tasks of one request across all workers. */
const TASKS_AT_ONCE = 5;
