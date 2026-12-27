import { z } from "zod";

/** Where a skill comes from, as it is stored with it. */
export const storedSource = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("written") }),
  z.object({
    kind: z.literal("uploaded"),
    plugin: z.object({ name: z.string(), path: z.string(), hash: z.string() }).nullable(),
  }),
  z.object({
    kind: z.literal("github"),
    hash: z.string(),
    owner: z.string(),
    repo: z.string(),
    ref: z.string(),
    /** The folder of the skill. Empty at the top. */
    path: z.string(),
    /** When someone last looked there for another version. */
    checkedAt: z.iso.datetime().nullable(),
    /** The commit of the version that waits, or null. */
    latest: z.string().nullable(),
  }),
]);
export type StoredSource = z.infer<typeof storedSource>;
