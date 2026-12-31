import { z } from "zod";
import { id } from "../primitives.ts";
import { deviceHarnesses } from "./harness.ts";
import { turnBegin, turnResult, turnPart, STEP_LIMIT, turnUsage } from "./turn.ts";

/**
 * Where the program for a computer is, as a package that `npx` installs or alone. The version is in the
 * address, because `npx` never asks again for an address it knows.
 */
export const RUNNER_PATH = "/api/runner";
export const runnerFile = (version: string, kind: "tgz" | "mjs") =>
  `${RUNNER_PATH}/${version.slice(0, 12)}.${kind}`;

/** The largest message on the WebSocket of someone who controls a computer, in bytes. */
export const SOCKET_MESSAGE_LIMIT = 300_000;
/** The same on that of a device. A whole turn has to fit when it begins. */
export const DEVICE_MESSAGE_LIMIT = 8_000_000;
/** How much of it is for the message around a turn or a part of one. */
export const DEVICE_ENVELOPE = 1000;
const turnId = id;
const number = z.int().positive();
/** What the API sends to a computer that is connected, as JSON. */
export const toDevice = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ping") }),
  /** Its person wants to know now what the computer offers. It answers with `report`. */
  z.object({ type: z.literal("report") }),
  z.object({ type: z.literal("begin"), turnId, begin: turnBegin }),
  z.object({ type: z.literal("result"), turnId, number, result: turnResult }),
  /** A part is saved. Until then the computer keeps it and sends it again after a new connection. */
  z.object({ type: z.literal("ack"), turnId, number }),
  /** Nobody waits for this turn any more. */
  z.object({ type: z.literal("stop"), turnId }),
]);
export type ToDevice = z.infer<typeof toDevice>;
/** What the computer sends back. It is online as long as it answers. */
export const fromDevice = z.discriminatedUnion("type", [
  z.object({ type: z.literal("pong") }),
  /**
   * The first message of a connection: the turns that the computer still has, and the number of the
   * last result that it heard in each.
   */
  z.object({
    type: z.literal("resume"),
    turns: z.array(z.object({ turnId, heard: z.int().nonnegative() })).max(1000),
  }),
  /** What the computer offers, again whenever it may have changed. It gets new turns only after this. */
  z.object({ type: z.literal("report"), harnesses: deviceHarnesses }),
  z.object({ type: z.literal("part"), turnId, number, part: turnPart }),
  /** The whole text so far of the step that `number` will be. */
  z.object({ type: z.literal("draft"), turnId, number, text: z.string().max(STEP_LIMIT) }),
  /**
   * What a turn that a plan pays has used so far, whenever that grew and again after a new connection.
   * It can come after the turn is over. Nothing answers it.
   */
  z.object({ type: z.literal("usage"), turnId, models: turnUsage }),
]);
export type FromDevice = z.infer<typeof fromDevice>;
export const DEVICE_PING_SECONDS = 10;
/** So long without a word, both ends let go of the turns under way. */
export const DEVICE_GONE_SECONDS = 60;

/**
 * The runner names its version, the SHA-256 of its program. The API answers any other than its own
 * with status 426 and the version to get.
 */
export const RUNNER_VERSION_HEADER = "x-runhall-runner";
/** With the value `gone` when no device has the key. A proxy in between never sets it. */
export const DEVICE_HEADER = "x-runhall-device";
/** The codes that end a connection for good. After any other, the runner connects again. */
export const DEVICE_CLOSED = { gone: 4401, replaced: 4409 } as const;
