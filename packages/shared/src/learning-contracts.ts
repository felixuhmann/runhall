import { z } from "zod";

const id = z.uuid().toLowerCase();
const versionNumber = z.int().positive();

/** What one lesson changed, from the version `from` to the version `to`. */
export const learnedChange = z.discriminatedUnion("of", [
  z.object({
    of: z.literal("skill"),
    skillId: id,
    /** The file with the changed passage. Null for the instructions. */
    file: z.string().nullable(),
    /** Null for a skill that was written from nothing. */
    from: versionNumber.nullable(),
    to: versionNumber,
    /** Whether the skill came with it, also as a copy of one that belongs to others. */
    isNew: z.boolean(),
  }),
  /** The agent changed its own name, instructions or skills. A new name alone makes no version. */
  z.object({
    of: z.literal("settings"),
    nameBefore: z.string(),
    from: versionNumber,
    to: versionNumber,
  }),
]);
/** `name` is that of the skill or of the agent, as it was then. */
export const lesson = z.object({
  name: z.string(),
  /** What changed and why, for people. */
  reason: z.string(),
  change: learnedChange,
});
/** Someone took back the lesson at the position `lesson`. */
export const undoneLesson = z.object({ lesson: z.int(), by: id });

export const setLearnsInput = z.object({ learns: z.boolean() });

export type Lesson = z.infer<typeof lesson>;
