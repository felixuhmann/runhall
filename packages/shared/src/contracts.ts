import { z } from "zod";
import { memberRole, role, workspaceKind } from "./access.ts";

/** Members plus unexpired invitations. */
export const SEAT_LIMIT = 20;

const id = z.uuid();
const name = z.string().trim().min(1, "Enter a name.").max(80, "Use 80 characters or fewer.");
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address.").max(254));
const instant = z.iso.datetime();
const timeZone = z.string().refine((value) => {
  try {
    return Boolean(new Intl.DateTimeFormat("en", { timeZone: value }));
  } catch {
    return false;
  }
}, "Choose a time zone from the list.");

/** Better Auth serves these at /api/auth. It enforces the same password length. */
export const PASSWORD_LENGTH = { min: 8, max: 128 };
const newPassword = z
  .string()
  .min(PASSWORD_LENGTH.min, `Use at least ${PASSWORD_LENGTH.min} characters.`)
  .max(PASSWORD_LENGTH.max, `Use ${PASSWORD_LENGTH.max} characters or fewer.`);
export const signUpInput = z.object({ name, email, password: newPassword });
export const signInInput = z.object({ email, password: z.string().min(1, "Enter your password.") });
export const requestResetInput = z.object({ email });
export const resetPasswordInput = z.object({ newPassword });
export const personName = z.object({ name });
export const createWorkspaceInput = z.object({ name, kind: workspaceKind, timeZone });
export const editWorkspaceInput = z.object({ name, timeZone });
export const inviteInput = z.object({ email, role: memberRole });
export const changeRoleInput = z.object({ role: memberRole });
export const transferInput = z.object({ userId: id });
export const joinInput = z.object({ workspaceId: id, token: z.string().min(1).max(200) });

export const inviteeInput = joinInput.extend({ name, password: newPassword });

/**
 * Who can create an account. `first` lasts until someone confirms an address and becomes the admin.
 * After that it is `invited`, or `open` if the admin chooses so.
 */
export const signUps = z.enum(["first", "invited", "open"]);
export type SignUps = z.infer<typeof signUps>;
export const signUpPolicy = z.object({ signUps });
export const installation = z.object({ openSignUps: z.boolean() });

export const workspaceSummary = z.object({ id, name: z.string(), kind: workspaceKind, role });
export const me = z.object({
  user: z.object({ id, name: z.string(), email: z.string() }),
  workspaces: z.array(workspaceSummary),
  /** Null for everyone but the installation's admin. */
  installation: installation.nullable(),
});
export const workspace = workspaceSummary.extend({
  timeZone: z.string(),
  owner: z.object({ userId: id, name: z.string() }),
  lastEdit: z.object({ by: z.string(), at: instant }).nullable(),
});
export const member = z.object({
  userId: id,
  name: z.string(),
  email: z.string(),
  role,
  joinedAt: instant,
});
export const invitation = z.object({
  id,
  email: z.string(),
  role: memberRole,
  status: z.enum(["pending", "expired"]),
  expiresAt: instant,
});
export const people = z.object({
  seats: z.object({ used: z.int(), limit: z.int() }),
  members: z.array(member),
  invitations: z.array(invitation),
});
/** What someone holding a valid invitation link may see before joining. */
export const joinPreview = z.object({
  workspaceName: z.string(),
  email: z.string(),
  role: memberRole,
});

export type Me = z.infer<typeof me>;
export type WorkspaceSummary = z.infer<typeof workspaceSummary>;
export type Workspace = z.infer<typeof workspace>;
export type Member = z.infer<typeof member>;
export type Invitation = z.infer<typeof invitation>;
export type People = z.infer<typeof people>;
export type JoinPreview = z.infer<typeof joinPreview>;

/**
 * Every expected failure. `not_found` is the same answer for a missing record, another workspace's
 * record and a workspace the caller does not belong to.
 */
export const problemCode = z.enum([
  "invalid",
  "unauthenticated",
  "forbidden",
  "not_found",
  "already_member",
  "owner_must_stay",
  "seats_full",
  "wrong_account",
  "mail_failed",
  "invite_only",
  "already_registered",
  "already_created",
  "too_many_emails",
]);
export type ProblemCode = z.infer<typeof problemCode>;
export const problem = z.object({ error: problemCode });
