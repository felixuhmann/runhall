import { randomUUID } from "node:crypto";
import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { AboutSales, PauseReason, ThreadFile } from "@company/shared";
import { MAC } from "@company/shared";
import { actorFields, nameOf } from "../../database/actors.ts";
import type { LookBack, Queue } from "../../platform/queue.ts";
import { storable, storableText } from "../../platform/stored-json.ts";
import { noteRecords } from "../agents/notes.repository.ts";
import type { NoteKey } from "../agents/notes.repository.ts";
import { isLeftOut, withoutNote } from "../agents/notes.rules.ts";
import { modelColumns, threadModel, unlessModelRemoved } from "../models/picked-model.rules.ts";
import type { ThreadModel } from "../models/picked-model.rules.ts";
import { wordsIn } from "../search/search.rules.ts";
import type { skillRecords } from "../skills/skills.repository.ts";
import {
  salesOf,
  threadRecords,
  WAITS_FOR_DEVICE,
  workColumn,
} from "../threads/threads.repository.ts";
import type { WorkOn } from "../threads/threads.rules.ts";
import { openCalls, personIn, routineIn } from "./history.rules.ts";
import { OPEN } from "./runs.rules.ts";
import { readEvent } from "./runs.schemas.ts";
import type { Cost, Draft, RunEvent, Step, Summary, Waited } from "./runs.schemas.ts";

export interface RunKey {
  conversationId: string;
  runId: string;
}

/** Whose words begin a new run, and the version of the agent it keeps. */
interface Work {
  userId: string;
  version: number;
}

/** What someone says, under the ID their browser gave it. */
interface Said {
  delegateTo: string | null;
  id: string;
  text: string;
  /** Started with `/`. */
  skillIds: Array<string>;
  by: string;
  /** The person an agent works for that says it. Null when a person does. */
  for: string | null;
  /** The routine that caused what an agent says. */
  routineId: string | null;
  files: Array<ThreadFile>;
}

/** Words for the teammates in `to`. Those of an agent name nobody. */
interface Note extends Omit<Said, "routineId" | "delegateTo" | "skillIds"> {
  to: Array<string>;
}

const eventFields = {
  position: true,
  runId: true,
  kind: true,
  content: true,
  createdAt: true,
  run: { select: { forId: true } },
} satisfies Prisma.EventSelect;

/** The right to write a run, until another worker takes it. */
export interface Claim extends RunKey {
  claim: number;
}

/** Null and everyone but the person whose words began a run read it without the note about them. */
const readable = (
  { run: { forId }, ...stored }: Prisma.EventGetPayload<{ select: typeof eventFields }>,
  personId: string | null,
) => {
  const event = readEvent(stored);
  return {
    position: stored.position,
    runId: stored.runId,
    at: stored.createdAt,
    forId,
    event: forId === personId ? event : withoutNote(event),
  };
};

type RunStatus = Prisma.RunModel["status"];

/** What people add to a thread, which wakes it for everyone. An agent can write the same. */
const WAKING = new Set<RunEvent["kind"]>(["question", "message", "note", "continued", "company"]);

export const isWaiting = ({ status }: { status: RunStatus }, jobId: string | null) =>
  status === "queued" && jobId === null;

/** A row of `workIn`, which has seen the newest work of its run. */
const workFrom = ({ forId, ...work }: { forId: string; kind: string; content: unknown }) => {
  const event = readEvent(work);
  return { routineId: routineIn(event), personId: personIn(event) ?? forId };
};

/**
 * The conversations that whoever acts can see, inside one transaction: a person's own and the
 * shared ones of public agents they can use, or those a public agent works in. Row-level security
 * leaves out all others.
 */
export function runRecords(
  tx: Transaction,
  workspaceId: string,
  queue: Queue,
  skills: ReturnType<typeof skillRecords>,
  asThreadReader: <T>(conversationId: string, work: () => Promise<T>) => Promise<T | null>,
) {
  const threads = threadRecords(tx, workspaceId);

  const held = ({ runId, claim }: Claim) =>
    ({ workspaceId, id: runId, claim, status: "running" }) satisfies Prisma.RunWhereInput;

  const insert = ({ conversationId, runId }: RunKey, from: number, events: Array<RunEvent>) =>
    tx.event.createMany({
      data: events.map((event, index) => ({
        workspaceId,
        conversationId,
        runId,
        position: from + index,
        kind: event.kind,
        content: storable(event.content),
        words: storableText(wordsIn(event)),
      })),
    });

  /** Needs the lock on the run that changing it gives, so that two events never get the same position. */
  const append = async ({ conversationId, runId }: RunKey, event: RunEvent) => {
    const { _max: last } = await tx.event.aggregate({
      where: { workspaceId, conversationId },
      _max: { position: true },
    });
    await insert({ conversationId, runId }, (last.position ?? 0) + 1, [event]);
    // Ends a look back that has begun, also when its worker is gone.
    await tx.run.updateMany({
      where: { workspaceId, conversationId, lookBack: { gt: 0 } },
      data: { lookBack: null },
    });
    if (WAKING.has(event.kind)) {
      const isFromAgent = "for" in event.content && event.content.for !== null;
      await (isFromAgent ? threads.stir(conversationId) : threads.wake(conversationId));
    }
  };

  /** Comes before a lock on a run, because everyone who removes runs takes the workspace first. */
  const keepWorkspace = () =>
    tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR KEY SHARE`;

  /**
   * Locks the run, so that nobody adds a message before the transaction ends. Adding the usage
   * needs the workspace too, and taking it after the run would deadlock with those who remove runs.
   */
  const finishStep = async (claim: Claim) => {
    await keepWorkspace();
    const { count } = await tx.run.updateMany({
      where: held(claim),
      data: { draft: Prisma.DbNull },
    });
    return count === 1;
  };

  /**
   * The event `work` that gave a run `own` its work: its first one, a message or an answer that reached
   * it, or the one that gave the work of the run it goes on from. What others ask in the same thread
   * begins runs of their own.
   */
  const workIn = (runId: Prisma.Sql) => Prisma.sql`
    FROM "run" own JOIN "event" work
      ON work."workspace_id" = own."workspace_id" AND work."conversation_id" = own."conversation_id"
      AND (work."position" = own."work_position" OR (work."run_id" = own."id" AND (
        work."kind" IN ('task', 'routine', 'question', 'message')
        OR (work."kind" = 'continued' AND work."content"->>'text' IS NOT NULL)
        OR (work."kind" = 'decided' AND work."content"->'decision'->>'kind' = 'answer')
      )))
    WHERE own."workspace_id" = ${workspaceId}::uuid AND own."id" = ${runId}`;

  /**
   * The time orders the runs. It is not that of the transaction, which may have waited long for the
   * lock, and not that of the API, because several can run with clocks that differ.
   */
  const start = async (
    { userId, version }: Work,
    { conversationId, runId }: RunKey,
    first: RunEvent,
    {
      requestId,
      handOffs,
      group,
      reason,
      skillIds = [],
      goesOnFrom,
      isUnwatched,
    }: {
      requestId: string;
      handOffs: number;
      group?: string;
      reason?: PauseReason;
      /** Started with `/` in a question. */
      skillIds?: Array<string>;
      /** The run whose work this one goes on with. It has the same skills and belongs to the same start of a routine. */
      goesOnFrom?: string;
      /** Nobody asked for it now, so it lets those of people go first. */
      isUnwatched?: boolean;
    },
  ) => {
    const isIdle = first.kind === "note" || first.kind === "copied";
    const status = isIdle ? "complete" : reason ? "paused" : "queued";
    const jobId = status === "queued" ? randomUUID() : null;
    const routineRunId = goesOnFrom
      ? Prisma.sql`(SELECT "routine_run_id" FROM "run" WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${goesOnFrom}::uuid)`
      : Prisma.sql`${first.kind === "routine" ? runId : null}::uuid`;
    const workPosition = goesOnFrom
      ? Prisma.sql`(SELECT max(work."position") ${workIn(Prisma.sql`${goesOnFrom}::uuid`)})`
      : Prisma.sql`NULL::int`;
    await tx.$executeRaw`
      INSERT INTO "run" ("workspace_id", "id", "conversation_id", "for_id", "agent_version", "created_at",
        "request_id", "routine_run_id", "work_position", "hand_offs", "status", "reason", "paused_at", "job_id")
      VALUES (${workspaceId}::uuid, ${runId}::uuid, ${conversationId}::uuid, ${userId}::uuid, ${version}::int, clock_timestamp(),
        ${requestId}::uuid, ${routineRunId}, ${workPosition}, ${handOffs}::int, ${status}::run_status, ${reason ? JSON.stringify(reason) : null}::jsonb,
        ${status === "paused" ? new Date() : null}, ${jobId}::uuid)`;
    // Another agent can start it, and sees none of the skills that only this one has.
    await asThreadReader(conversationId, () =>
      goesOnFrom ? skills.goOn(runId, goesOnFrom) : skills.begin(runId),
    );
    if (first.kind === "question") {
      first.content.skills = await skills.start(runId, skillIds);
    }
    await append({ conversationId, runId }, first);
    if (jobId) {
      await queue.add(tx, { workspaceId, conversationId, runId, claim: 0 }, jobId, {
        group,
        isUnwatched,
      });
    }
  };

  /**
   * The next Only me thread of this person with the agent starts with this model. Not while they only
   * ever took that of the agent, so that they still get another one when the agent does.
   */
  const rememberChoice = (conversationId: string) =>
    tx.$executeRaw`
      UPDATE "conversation" c SET "picked_at" = clock_timestamp()
      FROM "agent" a
      LEFT JOIN "agent_share" s
        ON s."workspace_id" = a."workspace_id" AND s."agent_id" = a."id" AND s."user_id" = scope_user()
      JOIN "agent_version" v ON v."workspace_id" = a."workspace_id" AND v."agent_id" = a."id"
        AND v."number" = coalesce(s."version", a."version")
      WHERE c."workspace_id" = ${workspaceId}::uuid AND c."id" = ${conversationId}::uuid
        AND a."workspace_id" = c."workspace_id" AND a."id" = c."agent_id"
        AND c."private_to" IS NOT NULL AND (
          (c."connection_id", c."model") IS DISTINCT FROM (v."connection_id", v."model")
          OR EXISTS (SELECT 1 FROM "conversation" earlier WHERE earlier."workspace_id" = c."workspace_id"
            AND earlier."private_to" = c."private_to" AND earlier."agent_id" = c."agent_id"
            AND earlier."picked_at" IS NOT NULL)
        )`;

  const readRun = async (
    conversationId: string,
    which: "first" | "latest",
    lock = Prisma.sql`FOR UPDATE`,
  ) => {
    const [run] = await tx.$queryRaw<
      Array<{
        id: string;
        status: RunStatus;
        reason: PauseReason | null;
        claim: number;
        requestId: string;
        handOffs: number;
        forId: string;
        /** The start of a routine that it belongs to. */
        routineRunId: string | null;
        agentVersion: number;
        waitsForDevice: boolean;
        awaited: Draft["command"];
      }>
    >`
      SELECT "id", "status"::text, "reason", "claim", request_id AS "requestId", hand_offs AS "handOffs", for_id AS "forId",
        "routine_run_id" AS "routineRunId", "agent_version" AS "agentVersion", ${WAITS_FOR_DEVICE} AS "waitsForDevice", "draft"->'command' AS "awaited" FROM "run" r
      WHERE "workspace_id" = ${workspaceId}::uuid AND "conversation_id" = ${conversationId}::uuid
      ORDER BY "created_at" ${which === "first" ? Prisma.sql`ASC` : Prisma.sql`DESC`} LIMIT 1
      ${lock}`;
    return run;
  };

  /** The latest run. It stays as it is until the transaction ends. */
  const hold = async (conversationId: string) => {
    // The first run never changes, so everyone who wants to add one waits here for their turn.
    await readRun(conversationId, "first");
    return readRun(conversationId, "latest");
  };

  /** The last step of a run, and the results of its calls so far. */
  const stepOf = async (runId: string) => {
    const row = await tx.event.findFirst({
      where: { workspaceId, runId, kind: "step" },
      orderBy: { position: "desc" },
    });
    const event = row && readEvent(row);
    return row && event?.kind === "step" ? { position: row.position, step: event.content } : null;
  };
  const resultsAfter = async (runId: string, position: number) => {
    const saved = await tx.event.findMany({
      where: { workspaceId, runId, kind: "result", position: { gt: position } },
    });
    return saved.flatMap((it) => {
      const result = readEvent(it);
      return result.kind === "result" ? [result.content] : [];
    });
  };

  const hasAfter = async (kinds: Array<string>, { conversationId }: RunKey, position: number) =>
    (await tx.event.count({
      where: { workspaceId, conversationId, kind: { in: kinds }, position: { gt: position } },
    })) > 0;

  /**
   * Someone allowed a call that has not run. It must not wait for the next message. One on the
   * computer of the person runs only when the model makes it again.
   */
  const isCallDue = async (conversationId: string) =>
    (await tx.request.count({
      where: {
        workspaceId,
        conversationId,
        state: "allowed",
        result: { equals: Prisma.DbNull },
        tool: { not: MAC },
      },
    })) > 0;

  /**
   * Whether this run was longer work that nobody has looked back at, and the last word in its thread.
   * Not while a card waits, because the work goes on after it.
   * Not in a task, where the caller has the result, and not in an Only me thread of a public agent,
   * because everyone who can use the agent can read what it learns.
   */
  const isLookBackDue = async ({ conversationId, runId }: RunKey, steps: number) => {
    const [due] = await tx.$queryRaw<Array<{ due: boolean }>>`
      SELECT true AS "due" FROM "conversation" c
      JOIN "agent" a ON a."workspace_id" = c."workspace_id" AND a."id" = c."agent_id" AND a."learns"
      JOIN "run" r ON r."workspace_id" = c."workspace_id" AND r."conversation_id" = c."id" AND r."id" = ${runId}::uuid
      WHERE c."workspace_id" = ${workspaceId}::uuid AND c."id" = ${conversationId}::uuid
        AND r."status" = 'complete' AND (c."agent_kind" = 'private' OR c."private_to" IS NULL)
        AND NOT EXISTS (SELECT 1 FROM "run" later WHERE later."workspace_id" = c."workspace_id"
          AND later."conversation_id" = c."id" AND later."created_at" > r."created_at")
        AND NOT EXISTS (SELECT 1 FROM "task" t WHERE t."workspace_id" = c."workspace_id"
          AND (t."conversation_id" = c."id" OR (t."caller_conversation_id" = c."id" AND t."reported_at" IS NULL)))
        AND NOT EXISTS (SELECT 1 FROM "request" q WHERE q."workspace_id" = c."workspace_id"
          AND q."conversation_id" = c."id" AND q."state" = 'open')
        AND (SELECT count(*) FROM "event" e WHERE e."workspace_id" = c."workspace_id" AND e."conversation_id" = c."id"
          AND e."kind" = 'step' AND e."position" > c."looked_back_to") >= ${steps}::int`;
    return due !== undefined;
  };

  return {
    /** Saved with the answer. The agent waits a little, because the person may go on writing. */
    lookBackLater: async (
      { conversationId, runId }: RunKey,
      { lookBackSteps, quiet }: { lookBackSteps: number; quiet: number },
    ) => {
      if (await isLookBackDue({ conversationId, runId }, lookBackSteps)) {
        await tx.run.updateMany({ where: { workspaceId, id: runId }, data: { lookBack: 0 } });
        await queue.addLookBack(tx, { workspaceId, conversationId, runId }, quiet);
      }
    },

    /** Makes the caller the only one who looks back. False when another worker has it or it is over. */
    takeLookBack: async ({ runId, attempt }: LookBack) =>
      (
        await tx.run.updateMany({
          where: { workspaceId, id: runId, lookBack: { lt: attempt } },
          data: { lookBack: attempt },
        })
      ).count === 1,

    /** Whether the caller still has it and nothing was added to the thread since `upTo`. */
    isLookingBack: async (job: LookBack, upTo: number, steps: number) =>
      (await tx.run.count({
        where: { workspaceId, id: job.runId, lookBack: job.attempt },
      })) === 1 &&
      (await tx.event.count({
        where: { workspaceId, conversationId: job.conversationId, position: { gt: upTo } },
      })) === 0 &&
      (await isLookBackDue(job, steps)),

    endLookBack: async ({ runId, attempt }: LookBack) => {
      await tx.run.updateMany({
        where: { workspaceId, id: runId, lookBack: attempt },
        data: { lookBack: null },
      });
    },

    /**
     * Whether the agent may still add what it learns. Not longer than the queue keeps such a job,
     * because every worker that had it can be lost.
     */
    isLookBackPending: async (conversationId: string) => {
      const [found] = await tx.$queryRaw<Array<{ pending: boolean }>>`
        SELECT r."look_back" IS NOT NULL AND r."status" = 'complete' AND EXISTS (
          SELECT 1 FROM "event" e WHERE e."workspace_id" = r."workspace_id"
            AND e."conversation_id" = r."conversation_id" AND e."run_id" = r."id"
            AND e."kind" = 'step' AND e."created_at" > now() - interval '1 hour') AS "pending"
        FROM "run" r
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."conversation_id" = ${conversationId}::uuid
        ORDER BY r."created_at" DESC LIMIT 1`;
      return found?.pending ?? false;
    },

    /** Needs `hold`. The next look back counts only the steps after this. */
    markLookedBack: async (conversationId: string) => {
      const { _max: last } = await tx.event.aggregate({
        where: { workspaceId, conversationId },
        _max: { position: true },
      });
      await tx.conversation.updateMany({
        where: { workspaceId, id: conversationId },
        data: { lookedBackTo: last.position ?? 0 },
      });
    },

    isUndone: async (conversationId: string, lesson: number) =>
      (await tx.event.count({
        where: {
          workspaceId,
          conversationId,
          kind: "undone",
          content: { path: ["lesson"], equals: lesson },
        },
      })) > 0,

    start,
    append,
    requestOf: (runId: string) =>
      tx.run.findUniqueOrThrow({
        where: { workspaceId_id: { workspaceId, id: runId } },
        select: { requestId: true, forId: true, handOffs: true },
      }),
    /**
     * A new thread, which needs `start`, because every thread has a run. Returns false when the ID is
     * taken, also by a thread that whoever acts cannot see.
     */
    open: async (thread: Omit<Prisma.ConversationCreateManyInput, "workspaceId">) => {
      const { count } = await tx.conversation.createMany({
        data: { workspaceId, ...thread },
        skipDuplicates: true,
      });
      return count === 1;
    },
    /** Fills a thread from `open` with the messages of another one. Nothing starts. */
    addCopied: async (
      work: Work,
      run: RunKey,
      first: Extract<RunEvent, { kind: "copied" }>,
      others: Array<Extract<RunEvent, { kind: "copied" }>>,
    ) => {
      await start(work, run, first, { requestId: run.runId, handOffs: 0 });
      await insert(run, 2, others);
    },
    setHandOffs: (id: string, handOffs: number) =>
      tx.run.updateMany({ where: { workspaceId, id }, data: { handOffs } }),

    lastStep: async (runId: string) => {
      const last = await stepOf(runId);
      return last && { ...last, results: await resultsAfter(runId, last.position) };
    },

    /** A later step never starts until all calls of the previous one have a result. */
    pending: async (runId: string) => {
      const last = await stepOf(runId);
      const calls = last ? openCalls(last.step.messages) : [];
      if (!last || calls.length === 0) {
        return [];
      }
      const results = await resultsAfter(runId, last.position);
      const done = new Set(results.map(({ toolCallId }) => toolCallId));
      return calls
        .filter((it) => !done.has(it.toolCallId))
        .map((it) => ({ ...it, step: last.position, seen: last.step.seen }));
    },

    /** Under hold: a waiting result belongs to the original call, made to its approval. */
    callState: async (
      conversationId: string,
      { step, toolCallId }: { step: number; toolCallId: string },
      approved: boolean,
    ) => {
      const row = await tx.event.findFirst({
        where: {
          workspaceId,
          conversationId,
          position: { gt: step },
          kind: { in: ["sent", approved ? "made" : "result"] },
          AND: [
            { content: { path: ["step"], equals: step } },
            { content: { path: ["toolCallId"], equals: toolCallId } },
          ],
        },
        orderBy: { position: "desc" },
        select: { kind: true },
      });
      return !row ? "open" : row.kind === "sent" ? "sent" : "done";
    },

    /** Under hold: what was written down before this call was sent. */
    sent: async (
      conversationId: string,
      { step, toolCallId }: { step: number; toolCallId: string },
    ) => {
      const row = await tx.event.findFirst({
        where: {
          workspaceId,
          conversationId,
          kind: "sent",
          AND: [
            { content: { path: ["step"], equals: step } },
            { content: { path: ["toolCallId"], equals: toolCallId } },
          ],
        },
        select: eventFields,
      });
      const event = row && readEvent(row);
      return row && event?.kind === "sent"
        ? { runId: row.runId, detail: event.content.detail, at: row.createdAt }
        : null;
    },

    /** A label for an approval comes from the same thread's page, never from the model. */
    browserPage: async (conversationId: string, ref: string | null) => {
      const row = await tx.event.findFirst({
        where: {
          workspaceId,
          conversationId,
          kind: { in: ["result", "made"] },
          AND: [
            { content: { path: ["output", "shown", "kind"], equals: "browser" } },
            ...(ref
              ? [{ content: { path: ["output", "text"], string_contains: "[ref=" + ref + "]" } }]
              : []),
          ],
        },
        orderBy: { position: "desc" },
        select: { kind: true, content: true },
      });
      const event = row && readEvent(row);
      return event && "output" in event.content ? event.content.output : null;
    },

    /** A call that the model made in this step, by its place among the calls. */
    callOf: async (conversationId: string, { step, call }: { step: number; call: number }) => {
      const row = await tx.event.findUnique({
        where: {
          workspaceId_conversationId_position: { workspaceId, conversationId, position: step },
        },
        select: { kind: true, content: true },
      });
      const event = row && readEvent(row);
      return event?.kind === "step"
        ? openCalls(event.content.messages).find((it) => it.call === call)
        : undefined;
    },

    /** The questions of tasks that this thread was woken for before. */
    questionsTold: async (conversationId: string) => {
      const rows = await tx.event.findMany({
        where: { workspaceId, conversationId, kind: "results" },
      });
      return new Set(
        rows
          .map(readEvent)
          .flatMap((event) =>
            event.kind === "results"
              ? event.content.waiting.flatMap((it) => it.questions.map((asked) => asked.requestId))
              : [],
          ),
      );
    },

    /** The cards that were decided or closed after this position. */
    decidedSince: async (conversationId: string, position: number) => {
      const rows = await tx.event.findMany({
        where: {
          workspaceId,
          conversationId,
          kind: { in: ["decided", "closed"] },
          position: { gt: position },
        },
      });
      return rows
        .map(readEvent)
        .flatMap(({ content }) => ("requestId" in content ? [content.requestId] : []));
    },

    /** Without what was said about a note, because others can read the answer later. */
    resultsOf: async (conversationId: string, step: number) => {
      const rows = await tx.event.findMany({
        where: {
          workspaceId,
          conversationId,
          kind: { in: ["result", "sent", "made"] },
          content: { path: ["step"], equals: step },
        },
        select: eventFields,
      });
      return rows.flatMap((row) => {
        const { event } = readable(row, null);
        return event.kind === "result" || event.kind === "sent" || event.kind === "made"
          ? [event.content]
          : [];
      });
    },

    /** Returns false when the model was removed in the meantime. Only a public agent has shared threads. */
    ask: async (
      work: Work,
      { conversationId, runId }: RunKey,
      {
        agent,
        isShared,
        question,
        delegateTo,
        skillIds,
        files,
        note,
        picked,
        about,
      }: {
        agent: { id: string; kind: "private" | "public" };
        isShared: boolean;
        question: string;
        delegateTo: string | null;
        skillIds: Array<string>;
        files: Array<ThreadFile>;
        /** The ID of the words and whom they are for, when they open the thread as a note. */
        note: Pick<Note, "id" | "to"> | null;
        picked: ThreadModel;
        /** What it is the work on, and what the thread is called for that. */
        about?: { on: WorkOn; title: string };
      },
    ) => {
      const created = await unlessModelRemoved(
        tx.conversation.createMany({
          data: {
            workspaceId,
            id: conversationId,
            privateTo: isShared ? null : work.userId,
            startedBy: work.userId,
            agentId: agent.id,
            agentKind: agent.kind,
            ...modelColumns(picked),
            ...(about && { ...workColumn(about.on), title: about.title }),
          },
          skipDuplicates: true,
        }),
      );
      if (created?.count === 1) {
        // Whoever gives an agent an issue or mentions it chooses no model.
        if (!about) {
          await rememberChoice(conversationId);
        }
        const run = { conversationId, runId };
        if (isShared) {
          await threads.addOwner(conversationId, work.userId);
        }
        const content = { text: question, by: work.userId, for: null, files };
        await start(
          work,
          run,
          note
            ? { kind: "note", content: { ...content, ...note } }
            : {
                kind: "question",
                content: { ...content, routineId: null, delegateTo, skills: [] },
              },
          { requestId: runId, handOffs: 0, skillIds },
        );
      }
      return created !== null;
    },

    /**
     * `model` is null once it was removed, and `privateTo` for a shared thread. Only its person sees the
     * name of `device`, and none of their agents does.
     */
    thread: async (conversationId: string) => {
      const [found] = await tx.$queryRaw<
        Array<{
          connectionId: string | null;
          deviceId: string | null;
          harness: string | null;
          model: string | null;
          /** The name of the device. */
          device: string | null;
          privateTo: string | null;
          /** The issue that the thread is the work on, unless that is in Trash. */
          issueNumber: number | null;
          /** The same for a company or a deal. */
          sales: AboutSales | null;
          agent: { id: string; name: string; face: string; kind: "private" | "public" };
        }>
      >`
        SELECT c."connection_id" AS "connectionId", c."device_id" AS "deviceId", c."harness", c."model",
          d."name" AS "device", c."private_to" AS "privateTo", i."number" AS "issueNumber",
          ${salesOf("c")} AS "sales",
          json_build_object('id', a."id", 'name', a."name", 'face', a."face", 'kind', c."agent_kind") AS "agent"
        FROM "conversation" c
        JOIN "actor" a ON a."workspace_id" = c."workspace_id" AND a."id" = c."agent_id"
        LEFT JOIN "device" d ON d."workspace_id" = c."workspace_id" AND d."id" = c."device_id"
        LEFT JOIN "issue" i ON i."workspace_id" = c."workspace_id" AND i."number" = c."issue_number"
          AND i."trashed_at" IS NULL
        WHERE c."workspace_id" = ${workspaceId}::uuid AND c."id" = ${conversationId}::uuid`;
      if (!found) {
        return null;
      }
      const { device, privateTo, issueNumber, sales, agent } = found;
      const shared = privateTo === null;
      return { model: threadModel(found), device, shared, privateTo, issueNumber, sales, agent };
    },

    /** Only the first worker with a live claim can choose the tools of this run. */
    pinTools: (claim: Claim, connected: Prisma.InputJsonValue) =>
      tx.run.updateMany({
        where: { ...held(claim), connected: { equals: Prisma.DbNull } },
        data: { connected },
      }),

    /**
     * Who a run works as, on the version it began with, and whose words began it. Undefined for whoever cannot open the thread any more.
     */
    agentOf: async (runId: string) => {
      const [found] = await tx.$queryRaw<
        Array<{
          id: string;
          kind: "private" | "public";
          name: string;
          instructions: string;
          version: number;
          tools: unknown;
          connected: unknown;
          forId: string;
          person: string;
          beganAt: Date;
          workspace: string;
          /** The key of the issue that the thread is the work on, unless that is in Trash. */
          issue: string | null;
          /** The same for a company or a deal. */
          sales: AboutSales | null;
        }>
      >`
        SELECT c."agent_id" AS "id", c."agent_kind"::text AS "kind", a."name", v."instructions", v."number" AS version, v.tools, r.connected, r."for_id" AS "forId",
          u."name" AS "person", r."created_at" AS "beganAt",
          w."name" AS "workspace", w."issue_prefix" || '-' || i."number" AS "issue",
          ${salesOf("c")} AS "sales"
        FROM "run" r
        JOIN "conversation" c ON c."workspace_id" = r."workspace_id" AND c."id" = r."conversation_id"
        JOIN "agent_version" v
          ON v."workspace_id" = r."workspace_id" AND v."agent_id" = c."agent_id" AND v."number" = r."agent_version"
        JOIN "actor" a ON a."workspace_id" = r."workspace_id" AND a."id" = c."agent_id"
        JOIN "user" u ON u."id" = r."for_id"
        JOIN "workspace" w ON w."id" = r."workspace_id"
        LEFT JOIN "issue" i ON i."workspace_id" = c."workspace_id" AND i."number" = c."issue_number"
          AND i."trashed_at" IS NULL
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."id" = ${runId}::uuid`;
      return found;
    },

    /**
     * What its agent knew about the person whose words began the run, when the run began. Undefined
     * without a note, and when they cleared it since.
     */
    noteOf: async (runId: string) => {
      const [found] = await tx.$queryRaw<Array<{ revision: number; text: string }>>`
        SELECT n."revision", n."text" FROM "run" r
        JOIN "conversation" c ON c."workspace_id" = r."workspace_id" AND c."id" = r."conversation_id"
        JOIN "person_note" n
          ON n."workspace_id" = r."workspace_id" AND n."agent_id" = c."agent_id"
          AND n."user_id" = r."for_id" AND n."revision" = r."note_revision"
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."id" = ${runId}::uuid`;
      return found;
    },

    /** Goes up with each change of the note that the run works with, also when someone clears it. */
    noteVersion: async (runId: string) => {
      const [found] = await tx.$queryRaw<Array<{ version: number | null }>>`
        SELECT max(n."revision") AS "version" FROM "run" r
        JOIN "conversation" c ON c."workspace_id" = r."workspace_id" AND c."id" = r."conversation_id"
        JOIN "person_note" n
          ON n."workspace_id" = r."workspace_id" AND n."agent_id" = c."agent_id"
          AND n."user_id" = r."for_id"
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."id" = ${runId}::uuid`;
      return found?.version ?? null;
    },

    /** Also includes finished runs whose tasks or cards are still open. */
    openWith: async (agentId: string): Promise<Array<RunKey>> => {
      const runs = await tx.run.findMany({
        where: {
          workspaceId,
          OR: [
            { status: { in: OPEN } },
            { tasks: { some: { reportedAt: null } } },
            { requests: { some: { state: "open" } } },
          ],
          conversation: { agentId },
        },
        select: { id: true, conversationId: true },
      });
      return runs.map(({ id, conversationId }) => ({ runId: id, conversationId }));
    },

    /** Needs `hold`, and a thread that may get another model. Returns false when this one is gone too. */
    pickModel: async (conversationId: string, picked: ThreadModel) => {
      const changed = await unlessModelRemoved(
        tx.conversation.updateMany({
          where: { workspaceId, id: conversationId },
          data: modelColumns(picked),
        }),
      );
      if (changed) {
        await rememberChoice(conversationId);
      }
      return changed !== null;
    },

    /** Null when this person never chose another model than that of the agent, or it was removed. */
    lastPicked: async (agentId: string, userId: string) => {
      const last = await tx.conversation.findFirst({
        where: {
          workspaceId,
          agentId,
          privateTo: userId,
          pickedAt: { not: null },
          model: { not: null },
        },
        select: { connectionId: true, deviceId: true, harness: true, model: true },
        orderBy: { pickedAt: "desc" },
      });
      return last && threadModel(last);
    },

    /** Needs `hold`, and a run that has ended. */
    followUp: (
      work: Work,
      key: RunKey,
      { skillIds, ...question }: Omit<Said, "by" | "for" | "routineId">,
      group?: string,
    ) =>
      start(
        work,
        key,
        {
          kind: "question",
          content: { ...question, skills: [], by: work.userId, for: null, routineId: null },
        },
        {
          requestId: group ?? key.runId,
          handOffs: 0,
          skillIds,
          ...(group && { group }),
        },
      ),

    /** The names of people and agents, also of those who left or were deleted. */
    names: async (ids: Array<string>) => {
      const found = await tx.actor.findMany({
        where: { workspaceId, id: { in: ids } },
        select: { id: true, ...actorFields },
      });
      return new Map(found.map(({ id, ...named }) => [id, nameOf(named)]));
    },

    /** The runs of a conversation, oldest first. */
    list: async (conversationId: string) => {
      const rows = await tx.run.findMany({
        where: { workspaceId, conversationId },
        select: {
          id: true,
          status: true,
          reason: true,
          draft: true,
          cutOff: true,
          claim: true,
          jobId: true,
        },
        orderBy: { createdAt: "asc" },
      });
      return rows.map(({ jobId, ...run }) => ({ ...run, waitsForDevice: isWaiting(run, jobId) }));
    },

    /** Where a thread stands, without what it says. Null when it is not there for the reader. */
    latest: async (conversationId: string) => {
      const last = await tx.event.findFirst({
        where: { workspaceId, conversationId },
        orderBy: { position: "desc" },
        select: {
          position: true,
          run: { select: { id: true, status: true, reason: true, handOffs: true, jobId: true } },
        },
      });
      if (!last) {
        return null;
      }
      const { jobId, ...run } = last.run;
      return { ...last, run: { ...run, waitsForDevice: isWaiting(run, jobId) } };
    },

    /** Only a request gets what was said about a note, and names the person it works for. */
    events: async (
      conversationId: string,
      { after = 0, personId = null }: { after?: number; personId?: string | null } = {},
    ) => {
      const rows = await tx.event.findMany({
        where: { workspaceId, conversationId, position: { gt: after } },
        select: eventFields,
        orderBy: { position: "asc" },
      });
      return rows.map((row) => readable(row, personId));
    },

    event: async (conversationId: string, position: number) => {
      const stored = await tx.event.findUnique({
        where: { workspaceId_conversationId_position: { workspaceId, conversationId, position } },
        select: eventFields,
      });
      return stored ? readable(stored, null).event : undefined;
    },

    /** Whether the note was cleared since the model made this call. Needs the lock on the note. */
    isCleared: async (conversationId: string, step: number, toolCallId: string) => {
      const stored = await tx.event.findUniqueOrThrow({
        where: {
          workspaceId_conversationId_position: { workspaceId, conversationId, position: step },
        },
        select: { kind: true, content: true },
      });
      const event = readEvent(stored);
      return (
        event.kind === "step" &&
        openCalls(event.content.messages).some(
          (call) => call.toolCallId === toolCallId && isLeftOut(call.toolName, call.input),
        )
      );
    },

    /**
     * Takes every word about the notes on whoever acts out of what agents did for them, or one agent.
     * It reaches the threads that they can no longer open too. Needs the lock on the note, or the
     * workspace for itself.
     */
    clearNotes: async (agentId: string | null) => {
      const rows = await tx.$queryRaw<
        Array<{ conversationId: string; position: number; kind: string; content: unknown }>
      >`
        SELECT "conversation_id" AS "conversationId", "position", "kind", "content"
        FROM own_note_events(${agentId}::uuid)`;
      const cleared = rows.map(({ conversationId, position, ...stored }) => ({
        conversationId,
        position,
        content: withoutNote(readEvent(stored)).content,
      }));
      await tx.$executeRaw`
        SELECT clear_own_note_events(${agentId}::uuid, ${JSON.stringify(cleared)}::jsonb)`;
    },

    hold,
    /** The latest run as it is now. Whoever changes it needs `hold`. */
    newest: (conversationId: string) => readRun(conversationId, "latest", Prisma.empty),

    /**
     * Like `hold`, for a run that also writes into another thread. Always in the order of the IDs,
     * because two agents can write into each other's thread at the same moment.
     */
    holdBoth: async (conversationId: string, other: string | null) => {
      if (other && other < conversationId) {
        await hold(other);
      }
      const run = await hold(conversationId);
      if (other && other > conversationId) {
        await hold(other);
      }
      return run;
    },

    /**
     * Whether a person wrote in `conversationId` after what the agent had seen when it made a call in
     * this step of its own thread. It cannot read another thread, so there the time decides.
     */
    hasNewWords: async (conversationId: string, own: { conversationId: string; step: number }) => {
      const isOwn = conversationId === own.conversationId;
      const [found] = await tx.$queryRaw<[{ hasNew: boolean }]>`
        SELECT EXISTS (
          SELECT 1 FROM "event" step
          JOIN "event" seen ON seen."workspace_id" = step."workspace_id"
            AND seen."conversation_id" = step."conversation_id"
            AND seen."position" = (step."content"->>'seen')::int
          JOIN "event" words ON words."workspace_id" = step."workspace_id"
            AND words."conversation_id" = ${conversationId}::uuid
            AND ${isOwn ? Prisma.sql`words."position" > seen."position"` : Prisma.sql`words."created_at" > seen."created_at"`}
          WHERE step."workspace_id" = ${workspaceId}::uuid
            AND step."conversation_id" = ${own.conversationId}::uuid AND step."position" = ${own.step}::int
            AND words."kind" IN ('question', 'message', 'note', 'continued')
            AND words."content"->>'text' IS NOT NULL AND words."content"->>'for' IS NULL
        ) AS "hasNew"`;
      return found.hasNew;
    },

    /**
     * Whose work a run does once it has seen its thread up to this position, or all of it, by the newest
     * work that it was given: the routine that caused it, or null when a person gave it in a message or
     * an answer, and the person who gave it or for whom an agent or a routine did. That can be another
     * person than the one whose words began the run.
     */
    workOf: async (runId: string, seen: number | null = null) => {
      const [work] = await tx.$queryRaw<[{ forId: string; kind: string; content: unknown }]>`
        SELECT own."for_id" AS "forId", work."kind"::text, work."content"
        ${workIn(Prisma.sql`${runId}::uuid`)} AND (${seen}::int IS NULL OR work."position" <= ${seen}::int)
        ORDER BY work."position" DESC LIMIT 1`;
      return workFrom(work);
    },

    /**
     * The same for steps that are saved, all in one query. The run of a step can have ended, when someone
     * allows a call that it made and another run makes it. Undefined for a step in a thread that whoever
     * acts cannot open.
     */
    worksOf: async (steps: Array<{ conversationId: string; step: number }>) => {
      const rows = await tx.$queryRaw<
        Array<{ index: number; forId: string; kind: string; content: unknown }>
      >`
        SELECT asked."index"::int, newest.*
        FROM unnest(
          ${steps.map(({ conversationId }) => conversationId)}::uuid[], ${steps.map(({ step }) => step)}::int[]
        ) WITH ORDINALITY asked("thread", "step", "index")
        JOIN "event" step ON step."workspace_id" = ${workspaceId}::uuid
          AND step."conversation_id" = asked."thread" AND step."position" = asked."step"
        CROSS JOIN LATERAL (
          SELECT own."for_id" AS "forId", work."kind"::text, work."content" ${workIn(Prisma.sql`step."run_id"`)}
            AND work."position" <= (step."content"->>'seen')::int
          ORDER BY work."position" DESC LIMIT 1
        ) newest`;
      const works = new Map(rows.map(({ index, ...work }) => [index, workFrom(work)]));
      return steps.map((_, index) => works.get(index + 1));
    },

    /** The name of a person and their time zone, or that of the workspace while they have none. */
    clockOf: async (userId: string) => {
      const [found] = await tx.$queryRaw<[{ person: string; timeZone: string }]>`
        SELECT u."name" AS "person", coalesce(u."time_zone", w."time_zone") AS "timeZone"
        FROM "user" u, "workspace" w
        WHERE u."id" = ${userId}::uuid AND w."id" = ${workspaceId}::uuid`;
      return found;
    },

    /** Whether a person wrote in the thread, answered a question or continued work there. */
    hasPerson: async (conversationId: string) => {
      const [found] = await tx.$queryRaw<[{ has: boolean }]>`
        SELECT EXISTS (
          SELECT 1 FROM "event"
          WHERE "workspace_id" = ${workspaceId}::uuid AND "conversation_id" = ${conversationId}::uuid
            AND "content"->>'for' IS NULL AND (
              ("kind" IN ('question', 'message', 'note') AND "content"->>'text' IS NOT NULL)
              OR "kind" = 'continued'
              OR ("kind" = 'decided' AND "content"->'decision'->>'kind' = 'answer')
            )
        ) AS "has"`;
      return found.has;
    },

    /** The message, Continue or follow-up that a browser gave this ID. */
    said: async (conversationId: string, id: string) => {
      const stored = await tx.event.findFirst({
        where: { workspaceId, conversationId, content: { path: ["id"], equals: id } },
        select: { runId: true, position: true, kind: true, content: true },
      });
      return stored && { ...stored, ...readEvent(stored) };
    },

    /** Whether a person continued this start of a routine, with words or without. Nobody else can. */
    isContinued: async (conversationId: string, routineRunId: string) =>
      (await tx.event.count({
        where: { workspaceId, conversationId, kind: "continued", run: { routineRunId } },
      })) > 0,

    hasContinuedAfter: (run: RunKey, position: number) => hasAfter(["continued"], run, position),

    /** Needs `hold`, and a run that is under way. */
    addMessage: async (run: RunKey, { skillIds, ...message }: Said) => {
      const content = {
        ...message,
        skills: await skills.start(run.runId, skillIds),
      };
      await append(run, { kind: "message", content });
    },

    /** Needs `hold`. The run stays as it is, whatever its state. */
    addNote: (run: RunKey, note: Note) => append(run, { kind: "note", content: note }),

    /** Needs `hold`, and a paused run. */
    continue: async (
      { conversationId, runId, claim, reason }: Claim & { reason: PauseReason | null },
      { skillIds, ...said }: Omit<Said, "text" | "for" | "routineId"> & { text: string | null },
      group?: string,
    ) => {
      const jobId = randomUUID();
      await tx.run.updateMany({
        where: { workspaceId, id: runId },
        data: {
          jobId,
          handOffs: 0,
          status: "queued",
          reason: Prisma.DbNull,
          draft: Prisma.DbNull,
        },
      });
      const content = {
        ...said,
        skills: await skills.start(runId, skillIds),
        reason,
        claim,
      };
      await append({ conversationId, runId }, readEvent({ kind: "continued", content }));
      await queue.add(tx, { workspaceId, conversationId, runId, claim }, jobId, { group });
    },

    /**
     * Makes the caller the only one who may write. The first one also fixes the note about the person
     * that the whole run gets, because whoever began the run may not see it. Null when there is
     * nothing left to do, or when a later attempt already has the run, because a frozen worker can get
     * its job late.
     */
    take: async (runId: string, jobId: string, attempt: number): Promise<Claim | null> => {
      // A run that is still marked as running lost its worker, perhaps during a model request. One on
      // a device costs nothing.
      const [run] = await tx.$queryRaw<Array<{ conversationId: string }>>`
        UPDATE "run"
        SET "claim" = ${attempt}, "status" = 'running', "draft" = NULL,
            "cut_off" = "cut_off" OR ("status" = 'running' AND EXISTS (
              SELECT 1 FROM "conversation" c WHERE c."workspace_id" = "run"."workspace_id"
                AND c."id" = "run"."conversation_id" AND c."device_id" IS NULL
            )),
            "note_revision" = CASE WHEN "claim" > 0 THEN "note_revision" ELSE (
              SELECT newest."revision" FROM (
                SELECT n."revision", n."text" FROM "person_note" n
                JOIN "conversation" c ON c."workspace_id" = n."workspace_id" AND c."agent_id" = n."agent_id"
                WHERE c."workspace_id" = "run"."workspace_id" AND c."id" = "run"."conversation_id"
                  AND n."user_id" = "run"."for_id"
                ORDER BY n."revision" DESC LIMIT 1
              ) newest
              WHERE newest."text" <> ''
            ) END
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${runId}::uuid
          AND "job_id" = ${jobId}::uuid AND "status" IN ('queued', 'running') AND "claim" < ${attempt}
        RETURNING "conversation_id" AS "conversationId"`;
      return run ? { ...run, runId, claim: attempt } : null;
    },

    /** Like `holds`, and nobody stops or takes the run before the transaction ends. */
    keep: async ({ runId, claim }: Claim) =>
      (
        await tx.$queryRaw<Array<unknown>>`
          SELECT 1 FROM "run" WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${runId}::uuid
            AND "claim" = ${claim}::int AND "status" = 'running' FOR SHARE`
      ).length > 0,

    holds: async (claim: Claim) => (await tx.run.count({ where: held(claim) })) === 1,

    /** Null when the run was stopped or taken by another worker. */
    handOffsOf: async (claim: Claim) =>
      (await tx.run.findFirst({ where: held(claim), select: { handOffs: true } }))?.handOffs ??
      null,

    /** Returns false when the run was stopped or taken by another worker, and changes nothing. */
    saveDraft: async (claim: Claim, draft: Draft, isCutOff = false) => {
      const { count } = await tx.run.updateMany({
        where: held(claim),
        data: { draft: storable(draft), ...(isCutOff && { cutOff: true }) },
      });
      return count === 1;
    },

    /**
     * An answer completes the run unless a person said or decided something it did not see, or
     * allowed a call that has not run. Returns whether there is more to do. If the note that the
     * request showed was cleared since, it saves none of its words either.
     */
    saveStep: async (claim: Claim, step: Step, isAnswer: boolean, note: NoteKey) => {
      if (!(await finishStep(claim))) {
        return null;
      }
      const isCleared =
        step.note !== null && !(await noteRecords(tx, workspaceId).holds(note, step.note));
      const isComplete =
        isAnswer &&
        !(await hasAfter(["message", "results", "decided"], claim, step.seen)) &&
        !(await isCallDue(claim.conversationId));
      if (isComplete) {
        await tx.run.updateMany({ where: held(claim), data: { status: "complete" } });
        await threads.rest(claim.conversationId, claim.runId);
      }
      const event: RunEvent = { kind: "step", content: step };
      await append(claim, isCleared ? withoutNote(event) : event);
      return !isComplete;
    },

    saveCost: (claim: Claim, cost: Cost) => append(claim, { kind: "spent", content: cost }),

    saveSummary: async (claim: Claim, summary: Summary) => {
      const isHeld = await finishStep(claim);
      if (isHeld) {
        await append(claim, { kind: "summary", content: summary });
      }
      return isHeld;
    },

    /**
     * Keeps the draft, which shows how far the step came. Only a person can go on from here, so
     * the thread comes back to them. Returns `due` and changes nothing when an allowed call has to
     * run first.
     */
    pause: async (claim: Claim, reason: PauseReason, isCutOff: boolean) => {
      await keepWorkspace();
      const { count } = await tx.run.updateMany({
        where: held(claim),
        // Changing the row takes its lock, so that a decision comes before this or after it.
        data: { claim: claim.claim, ...(isCutOff && { cutOff: true }) },
      });
      if (count === 0) {
        return "lost";
      }
      if (await isCallDue(claim.conversationId)) {
        return "due";
      }
      await tx.run.updateMany({
        where: held(claim),
        data: { status: "paused", reason, pausedAt: new Date() },
      });
      await threads.wake(claim.conversationId);
      return "paused";
    },

    /**
     * Gives the run back until the device of its thread reports: `queued`, but without a job. Needs
     * `lockReady`. Nobody hears of it, because no person has to do anything. Returns false when the run
     * was stopped or taken by another worker.
     */
    waitForDevice: async (claim: Claim, waited: Waited) => {
      const { count } = await tx.run.updateMany({
        where: held(claim),
        data: { status: "queued", jobId: null, draft: Prisma.DbNull },
      });
      if (count === 1) {
        await append(claim, { kind: "waited", content: waited });
      }
      return count === 1;
    },

    /**
     * Gives each run that waits for this device a job. Needs the lock on the device, so that no other run
     * begins to wait meanwhile. One in a thread that its person cannot open now waits for a later report.
     */
    wakeWaiting: async (deviceId: string) => {
      const woken = await tx.$queryRaw<
        Array<RunKey & { claim: number; jobId: string; group: string | null }>
      >`
        WITH waiting AS (
          SELECT r."id" FROM "run" r
          JOIN "conversation" c ON c."workspace_id" = r."workspace_id" AND c."id" = r."conversation_id"
          WHERE r."workspace_id" = ${workspaceId}::uuid AND c."device_id" = ${deviceId}::uuid
            AND ${WAITS_FOR_DEVICE}
          ORDER BY r."conversation_id" FOR UPDATE OF r
        )
        UPDATE "run" r SET "job_id" = gen_random_uuid() FROM waiting
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."id" = waiting."id"
        RETURNING r."id" AS "runId", r."conversation_id" AS "conversationId", r."claim", r."job_id" AS "jobId", (
          SELECT r."request_id" FROM "task" t WHERE t."workspace_id" = r."workspace_id"
            AND t."conversation_id" = r."conversation_id" AND t."ended_at" IS NULL
        ) AS "group"`;
      for (const { jobId, group, ...run } of woken) {
        await queue.add(tx, { workspaceId, ...run }, jobId, { group: group ?? undefined });
      }
    },

    /**
     * Ends a run that a new one takes over from. Needs `hold`. What it did and used stays, and no job
     * that was on its way can take it.
     */
    retire: (runId: string) =>
      tx.run.updateMany({
        where: { workspaceId, id: runId },
        data: { status: "stopped", jobId: null, reason: Prisma.DbNull, draft: Prisma.DbNull },
      }),

    /** The threads whose run waits for this device, as far as whoever acts can see them. */
    waitingOn: async (deviceId: string) => {
      const threads = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT c."id" FROM "conversation" c
        JOIN "run" r ON r."workspace_id" = c."workspace_id" AND r."conversation_id" = c."id"
        WHERE c."workspace_id" = ${workspaceId}::uuid AND c."device_id" = ${deviceId}::uuid
          AND ${WAITS_FOR_DEVICE}`;
      return threads.map(({ id }) => id);
    },

    /** Whether its person went on without a device in this thread. */
    hasLeftDevice: async (conversationId: string) =>
      (await tx.event.count({ where: { workspaceId, conversationId, kind: "company" } })) > 0,

    /** A paused run stays, because someone can still continue it, unless `from` names it too. */
    stop: async (
      { conversationId, runId }: RunKey,
      from: ReadonlyArray<RunStatus> = ["queued", "running"],
    ) => {
      await keepWorkspace();
      const [run] = await tx.$queryRaw<
        Array<{ isCutOff: boolean; text: string | null; command: Draft["command"] }>
      >`
        SELECT "draft"->>'text' AS "text", "draft"->'command' AS "command",
          "status" = 'running' AND EXISTS (
            SELECT 1 FROM "conversation" c WHERE c."workspace_id" = "run"."workspace_id"
              AND c."id" = "run"."conversation_id" AND c."device_id" IS NULL) AS "isCutOff"
        FROM "run"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "conversation_id" = ${conversationId}::uuid
          AND "id" = ${runId}::uuid AND "status"::text = ANY(${from})
        FOR UPDATE`;
      if (!run) {
        return;
      }
      await tx.run.updateMany({
        where: { workspaceId, id: runId },
        data: {
          status: "stopped",
          reason: Prisma.DbNull,
          draft: Prisma.DbNull,
          ...(run.isCutOff && { cutOff: true }),
        },
      });
      await threads.rest(conversationId, runId);
      const { text, command } = run;
      if (text || command) {
        const content = { text: text ?? "", command };
        await append({ conversationId, runId }, { kind: "stopped", content });
      }
    },
  };
}
