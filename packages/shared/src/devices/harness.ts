import { z } from "zod";
import { id, instant } from "../primitives.ts";

/** The coding tools that Runhall can run on a computer. `scripted` is for its own tests. */
export const harnessName = z.enum(["claude", "codex", "scripted"]);
export type HarnessName = z.infer<typeof harnessName>;
export const MODEL_NAME_LIMIT = 200;
export const deviceModelName = z.string().min(1).max(MODEL_NAME_LIMIT);
/** Who pays for what a harness does: a plan of the person, or their own key or cloud account. */
const payer = z.enum(["plan", "api_key", "cloud"]);
export type Payer = z.infer<typeof payer>;
/** What is used of a plan, by all that its person does with it. */
export const planLimits = z.object({
  readAt: instant,
  windows: z
    .array(
      z.object({
        label: z.string().max(100),
        /** How long it lasts. Null when nobody says. */
        minutes: z.int().positive().nullable(),
        /** In percent. */
        used: z.number().nonnegative(),
        resetsAt: instant.nullable(),
      }),
    )
    .max(20),
});
export type PlanLimits = z.infer<typeof planLimits>;
export const readyHarness = z.object({
  state: z.literal("ready"),
  harness: harnessName,
  pays: payer,
  /** The name of the plan, such as Max. */
  plan: z.string().max(100).nullable(),
  /** Null when it does not say. */
  limits: planLimits.nullable(),
  models: z
    .array(
      z.object({
        name: deviceModelName,
        title: deviceModelName,
        contextWindow: z.int().positive().nullable(),
      }),
    )
    .max(50),
});
export type ReadyHarness = z.infer<typeof readyHarness>;
/** What a harness on a computer can do now. Only one that is ready can take a turn. */
const deviceHarness = z.discriminatedUnion("state", [
  readyHarness,
  z.object({ state: z.literal("missing"), harness: harnessName }),
  z.object({
    state: z.literal("outdated"),
    harness: harnessName,
    version: z.string().max(100),
    /** The oldest one that works. */
    needs: z.string().max(100),
  }),
  z.object({ state: z.literal("signed_out"), harness: harnessName }),
]);
export type DeviceHarness = z.infer<typeof deviceHarness>;
export const deviceHarnesses = z.array(deviceHarness).max(10);

/** A model on a computer of the person whose Only me thread it is. */
export const deviceModel = z.object({ deviceId: id, harness: harnessName, model: deviceModelName });
export type DeviceModel = z.infer<typeof deviceModel>;

/** Why a plan or a key does not work now. Another request would fail too, or cost money. */
export const planFailure = z.enum(["signed_out", "limit", "extra_usage", "third_party"]);
export type PlanFailure = z.infer<typeof planFailure>;
/**
 * The plan or key of the person does not work now on `device`, which is the name of the computer.
 * `resetsAt` is when a used up plan works again.
 */
export const planPause = z.object({
  kind: z.literal("plan_failed"),
  because: planFailure,
  harness: harnessName,
  device: z.string(),
  resetsAt: instant.nullable(),
});
export type PlanPause = z.infer<typeof planPause>;

const spent = z.int().nonnegative();
/** Tokens at the prices that they have. None is in two of these. */
export const tokenCounts = z.object({
  /** Neither read from the cache nor written to it. */
  input: spent,
  cacheRead: spent,
  /** Into the cache, for a few minutes and for an hour. */
  cacheWrite: spent,
  cacheWriteHour: spent,
  /** With what the model thought. */
  output: spent,
});
export type TokenCounts = z.infer<typeof tokenCounts>;
