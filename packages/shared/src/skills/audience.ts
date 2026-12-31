import { z } from "zod";
import { id } from "../primitives.ts";

export const commit = z.string().regex(/^[a-f0-9]{40}$/u);

/** Whom a skill or a plugin is for: everyone, only whoever adds it, or one agent only. */
export const audience = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("team") }),
  z.object({ kind: z.literal("mine") }),
  z.object({ kind: z.literal("agent"), agentId: id }),
]);

/** Where on GitHub one or more skills are. `ref` is a branch, a tag or a commit. */
export const gitHubPlace = z.object({
  owner: z.string().regex(/^[a-z0-9-]+$/iu),
  repo: z.string().regex(/^(?!\.{1,2}$)[a-z0-9._-]+$/iu),
  ref: z.string().min(1).max(255),
  path: z.string().max(4096),
});

export type Audience = z.infer<typeof audience>;
