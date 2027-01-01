import { z } from "zod";
import { deviceModel, readyHarness } from "../devices/harness.ts";
import { UNPRINTABLE, id, printable, name } from "../primitives.ts";
import { budget } from "./budget.ts";

export const CONNECTION_LIMIT = 10;
export const MODEL_LIMIT = 20;

/** As it is saved, where one letter can take six characters. The limit counts those. */
const modelAddress = z
  .string()
  .trim()
  .pipe(z.url({ protocol: /^https?$/u, error: "Enter an address that starts with https://." }))
  .transform((value) => new URL(value))
  .refine(
    ({ username, password, search, hash }) => !(username || password || search || hash),
    "Use an address without a sign-in, a question mark or a #.",
  )
  .transform(({ origin, pathname }) => origin + pathname.replace(/\/+$/u, ""))
  .pipe(z.string().max(500, "Use 500 characters or fewer."));
const modelName = z
  .string()
  .trim()
  .min(1, "Enter the name of a model.")
  .max(200, "Use 200 characters or fewer.")
  .regex(printable, UNPRINTABLE);
/** Without a `key`, a connection keeps the one it has. A new one then has none. */
export const saveConnectionInput = z.object({
  name,
  address: modelAddress,
  key: z
    .string()
    .trim()
    .max(4000, "Use 4,000 characters or fewer.")
    .regex(/^[\u0021-\u007e]+$/u, "A key has no spaces or special letters.")
    .nullable(),
});
export const modelInput = z.object({ name: modelName });
/** A model of a connection. The owner picks one as the default, and each agent can have its own. */
export const pickedModel = z.object({ connectionId: id, model: modelName });
/** What a thread runs on and keeps. `"deviceId" in` tells them apart, so neither may have more keys. */
export const threadModel = z.union([pickedModel.strict(), deviceModel.strict()]);
export type ThreadModel = z.infer<typeof threadModel>;
/** The same for the same model of the same connection or device. */
export const modelKey = (model: ThreadModel) =>
  "deviceId" in model
    ? `${model.deviceId}/${model.harness}/${model.model}`
    : `${model.connectionId}/${model.model}`;

export const modelConnection = z.object({
  id,
  name: z.string(),
  address: z.string(),
  hasKey: z.boolean(),
  models: z.array(
    z.object({
      name: z.string(),
      /** Whether its endpoint says what a request costs. */
      reportsCost: z.boolean(),
      readsPictures: z.boolean(),
    }),
  ),
  budget: budget.nullable(),
  /** What it reported this month. `usd` leaves out requests without a charge. */
  used: z.object({ usd: z.number(), tokens: z.number() }),
});
/** A model that an endpoint lists. `title` is what its provider calls it. */
export const offeredModel = z.object({ name: z.string(), title: z.string().nullable() });

/** What the caller may pick from, without addresses or keys. */
export const modelChoices = z.object({
  endpoints: z.array(z.object({ id, name: z.string(), models: z.array(z.string()) })),
  /** Their own computers that offer something, for Only me threads. */
  devices: z.array(
    z.object({
      id,
      name: z.string(),
      isOnline: z.boolean(),
      harnesses: z.array(readyHarness),
    }),
  ),
  /** One of their computers is online and has not said yet what it runs, so more can come any moment. */
  isWaiting: z.boolean(),
  default: pickedModel.nullable(),
});
export const modelSettings = z.object({
  connections: z.array(modelConnection),
  default: pickedModel.nullable(),
});
/** Why an endpoint or a model failed its test. The endpoint's own words can repeat the key, so they stay out. */
const modelFailureReason = z.enum([
  "address_refused",
  "unreachable",
  "key_refused",
  "unknown_model",
  "no_tools",
  "no_answer",
  "timed_out",
  "endpoint_error",
]);
const modelFailure = z.object({
  /** Absent when the endpoint itself failed. */
  model: z.string().optional(),
  reason: modelFailureReason,
  /** The HTTP status the endpoint answered with, if that was the failure. */
  status: z.int().optional(),
});
export const connectionResult = z.discriminatedUnion("saved", [
  z.object({ saved: z.literal(true), connection: modelConnection }),
  z.object({ saved: z.literal(false), failure: modelFailure }),
]);

export type SaveConnectionInput = z.infer<typeof saveConnectionInput>;
export type PickedModel = z.infer<typeof pickedModel>;
export type ModelChoices = z.infer<typeof modelChoices>;
export type ModelConnection = z.infer<typeof modelConnection>;
export type ModelSettings = z.infer<typeof modelSettings>;
export type OfferedModel = z.infer<typeof offeredModel>;
export type ModelFailure = z.infer<typeof modelFailure>;
export type ConnectionResult = z.infer<typeof connectionResult>;
