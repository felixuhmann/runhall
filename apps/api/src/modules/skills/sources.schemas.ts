import { z } from "zod";

/** Where one version of a skill comes from, as it is stored with it. */
export const storedSource = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("written") }),
  z.object({
    kind: z.literal("uploaded"),
    /**
     * Of the folder as its plugin had it, also after an edit here. Null for one that came without a
     * plugin.
     */
    hash: z.string().nullable(),
  }),
  z.object({
    kind: z.literal("github"),
    owner: z.string(),
    repo: z.string(),
    ref: z.string(),
    /** The folder of the skill. Empty at the top. */
    path: z.string(),
    commit: z.string(),
  }),
]);
export type StoredSource = z.infer<typeof storedSource>;
