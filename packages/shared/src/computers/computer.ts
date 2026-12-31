import { z } from "zod";
import { id } from "../primitives.ts";

/** Why a computer did not wake up. */
const wakeProblem = z.enum([
  "docker_away",
  "docker_slow",
  "no_image",
  /** As many are awake as the server allows. */
  "too_many_awake",
  "failed",
]);

/** Why a computer is off. `lost` says that its files are gone. */
export const computerProblem = z.enum([...wakeProblem.options, "lost"]);

/** The computer that the caller uses with an agent. */
export const computer = z.discriminatedUnion("state", [
  /** This installation has no Docker, so no agent has a computer. */
  z.object({ state: z.literal("unavailable") }),
  /** It wakes up when the agent uses it. `problem` says why it did not the last time. */
  z.object({ state: z.literal("asleep"), problem: wakeProblem.nullable() }),
  /** Someone asked to wake it up. `problem` says what it waits for. */
  z.object({ state: z.literal("waking"), problem: wakeProblem.nullable() }),
  /** `homeBytes` is what its files took when it woke up, and null until that is known. */
  z.object({ state: z.literal("awake"), homeBytes: z.number().nullable() }),
  /** Its files are gone. It stays off until a person starts with an empty one. */
  z.object({ state: z.literal("lost") }),
]);

export type WakeProblem = z.infer<typeof wakeProblem>;
export type ComputerProblem = z.infer<typeof computerProblem>;
export type Computer = z.infer<typeof computer>;

/** What people in one thread may see about its desktop. */
export const desktop = z.discriminatedUnion("state", [
  z.object({ state: z.literal("unavailable") }),
  z.object({ state: z.literal("asleep") }),
  z.object({
    state: z.literal("awake"),
    isPublic: z.boolean(),
    canDrive: z.boolean(),
    driver: z
      .object({ name: z.string(), isYou: z.boolean(), remainingMs: z.int().nonnegative() })
      .nullable(),
    /** What the caller records in this thread, or did until a few minutes ago. */
    recording: z
      .object({ id, milliseconds: z.number(), actions: z.number(), isOver: z.boolean() })
      .nullable(),
  }),
]);
export type Desktop = z.infer<typeof desktop>;
