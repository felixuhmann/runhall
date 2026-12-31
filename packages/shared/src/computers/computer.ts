import { z } from "zod";

const id = z.uuid().toLowerCase();

/** Bytes of one file, uploaded or attached by an agent. */
export const FILE_SIZE_LIMIT = 25_000_000;
/** Files that one message can bring. */
export const FILE_LIMIT = 10;

/** The files that go with a message, uploaded before. */
export const sentFileIds = z
  .array(id)
  .overwrite((ids) => [...new Set(ids)])
  .max(FILE_LIMIT);

/** `name` is the one it has in its thread, where no two files share one. */
export const threadFile = z.object({ id, name: z.string(), size: z.int() });

/** The header that carries the name of an uploaded file, percent-encoded. */
export const FILE_NAME_HEADER = "x-file-name";

/** Why a computer did not wake up. */
export const wakeProblem = z.enum([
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

export type ThreadFile = z.infer<typeof threadFile>;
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
