import { randomUUID } from "node:crypto";
import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { PauseReason, RunStatus, ThreadFile } from "@company/shared";
import type { Queue } from "../../platform/queue.ts";
import { storable } from "../../platform/stored-json.ts";
import { noteRecords } from "../agents/notes.repository.ts";
import type { NoteKey } from "../agents/notes.repository.ts";
import { withoutNote } from "../agents/notes.rules.ts";
import { unlessModelRemoved } from "../models/models.repository.ts";
import { modelColumns } from "../models/picked-model.rules.ts";
import type { ThreadModel } from "../models/picked-model.rules.ts";
import { threadRecords, WAITS_FOR_DEVICE, workColumn } from "../threads/threads.repository.ts";
import type { WorkOn } from "../threads/threads.rules.ts";
import { eventRecords } from "./events.repository.ts";
import type { Note, RunKey, Said } from "./events.repository.ts";
import { personIn, routineIn } from "./history.rules.ts";
import { requestRecords } from "./requests.repository.ts";
import { isWaiting, OPEN } from "./runs.rules.ts";
import { readEvent } from "./runs.schemas.ts";
import type { Cost, Draft, RunEvent, Step, Summary, Waited } from "./runs.schemas.ts";
import type { runSkillRecords } from "./skills.repository.ts";

/** Whose words begin a new run, and the version of the agent it keeps. */
interface Work {
  userId: string;
  version: number;
}

/** The right to write a run, until another worker takes it. */
export interface Claim extends RunKey {
  claim: number;
}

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
  skills: ReturnType<typeof runSkillRecords>,
  asThreadReader: <T>(conversationId: string, work: () => Promise<T>) => Promise<T | null>,
) {
  const events = eventRecords(tx, workspaceId);
  const requests = requestRecords(tx, workspaceId);
  const threads = threadRecords(tx, workspaceId);

  const held = ({ runId, claim }: Claim) =>
    ({ workspaceId, id: runId, claim, status: "running" }) satisfies Prisma.RunWhereInput;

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
    await events.append({ conversationId, runId }, first);
    if (jobId) {
      await queue.add(tx, { workspaceId, conversationId, runId, claim: 0 }, jobId, {
        group,
        isUnwatched,
      });
    }
  };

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

  return {
    start,
    requestOf: (runId: string) =>
      tx.run.findUniqueOrThrow({
        where: { workspaceId_id: { workspaceId, id: runId } },
        select: { requestId: true, forId: true, handOffs: true },
      }),
    /** Fills a thread from `open` with the messages of another one. Nothing starts. */
    addCopied: async (
      work: Work,
      run: RunKey,
      first: Extract<RunEvent, { kind: "copied" }>,
      others: Array<Extract<RunEvent, { kind: "copied" }>>,
    ) => {
      await start(work, run, first, { requestId: run.runId, handOffs: 0 });
      await events.insert(run, 2, others);
    },
    setHandOffs: (id: string, handOffs: number) =>
      tx.run.updateMany({ where: { workspaceId, id }, data: { handOffs } }),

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
          await threads.rememberChoice(conversationId);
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

    /** Only the first worker with a live claim can choose the tools of this run. */
    pinTools: (claim: Claim, connected: Prisma.InputJsonValue) =>
      tx.run.updateMany({
        where: { ...held(claim), connected: { equals: Prisma.DbNull } },
        data: { connected },
      }),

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

    /** Needs `hold`, and a run that is under way. */
    addMessage: async (run: RunKey, { skillIds, ...message }: Said) => {
      const content = {
        ...message,
        skills: await skills.start(run.runId, skillIds),
      };
      await events.append(run, { kind: "message", content });
    },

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
      await events.append({ conversationId, runId }, readEvent({ kind: "continued", content }));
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
        !(await events.hasAfter(["message", "results", "decided"], claim, step.seen)) &&
        !(await requests.isCallDue(claim.conversationId));
      if (isComplete) {
        await tx.run.updateMany({ where: held(claim), data: { status: "complete" } });
        await threads.rest(claim.conversationId, claim.runId);
      }
      const event: RunEvent = { kind: "step", content: step };
      await events.append(claim, isCleared ? withoutNote(event) : event);
      return !isComplete;
    },

    saveCost: (claim: Claim, cost: Cost) => events.append(claim, { kind: "spent", content: cost }),

    saveSummary: async (claim: Claim, summary: Summary) => {
      const isHeld = await finishStep(claim);
      if (isHeld) {
        await events.append(claim, { kind: "summary", content: summary });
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
      if (await requests.isCallDue(claim.conversationId)) {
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
        await events.append(claim, { kind: "waited", content: waited });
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
        await events.append({ conversationId, runId }, { kind: "stopped", content });
      }
    },
  };
}
