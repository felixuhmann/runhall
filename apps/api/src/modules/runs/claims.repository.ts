import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { PauseReason } from "@company/shared";
import { storable } from "../../platform/stored-json.ts";
import { noteRecords } from "../agents/notes.repository.ts";
import type { NoteKey } from "../agents/notes.repository.ts";
import { withoutNote } from "../agents/notes.rules.ts";
import { threadRecords } from "../threads/threads.repository.ts";
import { eventRecords } from "./events.repository.ts";
import type { RunKey } from "./events.repository.ts";
import { requestRecords } from "./requests.repository.ts";
import type { Cost, Draft, RunEvent, Step, Summary, Waited } from "./runs.schemas.ts";

/** The right to write a run, until another worker takes it. */
export interface Claim extends RunKey {
  claim: number;
}

/** Comes before a lock on a run, because everyone who removes runs takes the workspace first. */
export const keepWorkspace = (tx: Transaction, workspaceId: string) =>
  tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR KEY SHARE`;

/**
 * What the worker writes that has a run, until another one takes it or someone stops it. Row-level
 * security leaves out the runs that whoever acts cannot see.
 */
export function claimRecords(tx: Transaction, workspaceId: string) {
  const events = eventRecords(tx, workspaceId);
  const requests = requestRecords(tx, workspaceId);
  const threads = threadRecords(tx, workspaceId);

  const held = ({ runId, claim }: Claim) =>
    ({ workspaceId, id: runId, claim, status: "running" }) satisfies Prisma.RunWhereInput;

  /**
   * Locks the run, so that nobody adds a message before the transaction ends. Adding the usage
   * needs the workspace too, and taking it after the run would deadlock with those who remove runs.
   */
  const finishStep = async (claim: Claim) => {
    await keepWorkspace(tx, workspaceId);
    const { count } = await tx.run.updateMany({
      where: held(claim),
      data: { draft: Prisma.DbNull },
    });
    return count === 1;
  };

  return {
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

    /** Only the first worker with a live claim can choose the tools of this run. */
    pinTools: (claim: Claim, connected: Prisma.InputJsonValue) =>
      tx.run.updateMany({
        where: { ...held(claim), connected: { equals: Prisma.DbNull } },
        data: { connected },
      }),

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
      await keepWorkspace(tx, workspaceId);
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
      // The time of the database, because the inbox compares it with when someone read the thread.
      await tx.$executeRaw`
        UPDATE "run" SET "status" = 'paused', "reason" = ${JSON.stringify(reason)}::jsonb, "paused_at" = clock_timestamp()
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${claim.runId}::uuid`;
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
  };
}
