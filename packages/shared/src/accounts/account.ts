import { z } from "zod";
import { id, name, timeZone } from "../primitives.ts";
import { memberRole } from "../workspaces/access.ts";
import { workspaceSummary } from "../workspaces/workspace.ts";

/** Better Auth serves these at /api/auth. It enforces the same password length. */
export const PASSWORD_LENGTH = { min: 8, max: 128 };
export const newPassword = z
  .string()
  .min(PASSWORD_LENGTH.min, `Use at least ${PASSWORD_LENGTH.min} characters.`)
  .max(PASSWORD_LENGTH.max, `Use ${PASSWORD_LENGTH.max} characters or fewer.`);
export const personName = z.object({ name });
export const joinInput = z.object({ workspaceId: id, token: z.string().min(1).max(200) });

export const inviteeInput = joinInput.extend({ name, password: newPassword });

/**
 * Who can create an account. `first` lasts until someone confirms an address and becomes the admin.
 * After that it is `invited`, or `open` if the admin chooses so.
 */
const signUps = z.enum(["first", "invited", "open"]);
export type SignUps = z.infer<typeof signUps>;
export const signUpPolicy = z.object({ signUps });
export const installation = z.object({ openSignUps: z.boolean() });

export const me = z.object({
  user: z.object({ id, name: z.string(), email: z.string() }),
  workspaces: z.array(workspaceSummary),
  /** Null for everyone but the installation's admin. */
  installation: installation.nullable(),
});
export const timeZoneInput = z.object({ timeZone });
/** What someone holding a valid invitation link may see before joining. */
export const joinPreview = z.object({
  workspaceName: z.string(),
  email: z.string(),
  role: memberRole,
});

export type Me = z.infer<typeof me>;
export type JoinPreview = z.infer<typeof joinPreview>;
