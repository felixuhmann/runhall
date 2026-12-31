import { z } from "zod";
import { planPause } from "../devices/harness.ts";
import type { PlanPause } from "../devices/harness.ts";
import type { DraftProblem } from "../learning/recording.ts";
import { budgetUsedUp } from "../models/budget.ts";
import { namedAgent } from "../names.ts";
import { id, instant } from "../primitives.ts";
import { awaitedCommand } from "./command.ts";
import { lookup } from "./step.ts";

export const reply = z.object({ text: z.string(), lookups: z.array(lookup) });
export const position = z.int();
/** Why work waits for a person. */
export const pauseReason = z.union([
  z.enum([
    "model_failed",
    "model_removed",
    "too_many_steps",
    "too_many_hand_offs",
    "worker_lost",
    "repeated_call",
    "too_long",
    /** The connection to the device broke again and again while it worked. */
    "device_lost",
  ]),
  budgetUsedUp,
  planPause,
]);
/**
 * A thread keeps its model. Only when it pauses because of that model or its provider, whoever goes
 * on may pick another one. The budget of a person covers every model, so another one does not help.
 * From a device it then goes only to another one of the same person. `threads.continueOnCompany` does the rest.
 */
export const mayChangeModel = (reason: z.infer<typeof pauseReason> | null) =>
  reason !== null &&
  (typeof reason === "object"
    ? reason.kind !== "weekly_budget_used_up"
    : ["model_removed", "model_failed", "too_long", "device_lost"].includes(reason));
/** The plan or key of a device failed. Only its person goes on, because another try may cost them money. */
export const isPlanPause = (
  reason: z.infer<typeof waitReason> | DraftProblem | null,
): reason is PlanPause => typeof reason === "object" && reason?.kind === "plan_failed";
export const runStatus = z.enum(["queued", "running", "complete", "stopped", "paused"]);
export const isUnderWay = (status: z.infer<typeof runStatus>) =>
  status === "queued" || status === "running";
/** A thread can wait for its next run, or for a person who decides about a card. */
export const waitReason = z.union([pauseReason, z.literal("request")]);
const doing = z
  .union([
    z.enum(["retrying", "summarizing"]),
    z.object({ title: z.string(), progress: z.number().nullable() }),
  ])
  .nullable();
/** The work on one question. */
export const run = z.object({
  id,
  status: runStatus,
  /** Rises each time a worker takes it. */
  claim: z.int(),
  /** Whether it goes on by itself once the device of the thread is back. It is `queued` until then. */
  waitsForDevice: z.boolean(),
  /** Null unless the run is paused. */
  reason: pauseReason.nullable(),
  /** The step in progress, or the one that was cut off when the run paused. */
  draft: reply
    .extend({
      doing,
      command: awaitedCommand.nullable(),
    })
    .nullable(),
  /**
   * What it used, or null while it is under way. `usd` is null unless every request that the
   * workspace pays for reported its charge. `isAtLeast` says that a request ended without reporting.
   */
  used: z
    .object({ usd: z.number().nullable(), tokens: z.number(), isAtLeast: z.boolean() })
    .nullable(),
});
export const task = z.object({
  id,
  step: position,
  title: z.string(),
  agent: namedAgent,
  conversationId: id.nullable(),
  state: z.enum(["working", "waiting", "complete", "stopped"]),
  reason: z.union([waitReason, z.literal("deleted")]).nullable(),
  waitingOn: namedAgent.nullable(),
  since: instant,
  endedAt: instant.nullable(),
  /** Still part of the caller's work, even between finishing and delivery. */
  open: z.boolean(),
  activity: z
    .object({
      status: runStatus,
      /** The device that it waits for. */
      waitsFor: z.string().nullable(),
      doing,
      lookup: lookup.nullable(),
      command: z.string().nullable(),
      writing: z.boolean(),
    })
    .nullable(),
});
export type Task = z.infer<typeof task>;

export type WaitReason = z.infer<typeof waitReason>;
export type Reply = z.infer<typeof reply>;
export type RunStatus = z.infer<typeof runStatus>;
export type PauseReason = z.infer<typeof pauseReason>;
export type Run = z.infer<typeof run>;
