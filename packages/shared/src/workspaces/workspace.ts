import { z } from "zod";
import { id, instant, name, timeZone, currency } from "../primitives.ts";
import { role } from "./access.ts";

/** What stands before the number of an issue, such as FOR in FOR-12. */
const issuePrefix = z
  .string()
  .regex(/^[A-Z][A-Z0-9]{1,4}$/u, "Use 2 to 5 capital letters or digits, a letter first.");

export const createWorkspaceInput = z.object({ name, timeZone });
export const editWorkspaceInput = z.object({ name, timeZone, issuePrefix });
export const transferInput = z.object({ userId: id });

export const workspaceSummary = z.object({ id, name: z.string(), role });
export const workspace = workspaceSummary.extend({
  timeZone: z.string(),
  issuePrefix: z.string(),
  currency,
  owner: z.object({ userId: id, name: z.string() }),
  lastEdit: z.object({ by: z.string(), at: instant }).nullable(),
});

export type WorkspaceSummary = z.infer<typeof workspaceSummary>;
export type Workspace = z.infer<typeof workspace>;
