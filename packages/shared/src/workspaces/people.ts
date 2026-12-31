import { z } from "zod";
import { SEAT_LIMIT } from "../limits.ts";
import { email, id, instant, name } from "../primitives.ts";
import { memberRole, role } from "./access.ts";

export const inviteInput = z.object({ email, role: memberRole });
export const changeRoleInput = z.object({ role: memberRole });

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
/**
 * People grouped by what they may read. What they may change is `role`. Whoever holds an
 * `unrestricted` one reads every page, like the owner.
 */
export const readRole = z.object({
  id,
  name: z.string(),
  unrestricted: z.boolean(),
  memberIds: z.array(id),
});
export const people = z.object({
  seats: z.object({ used: z.int(), limit: z.int() }),
  members: z.array(member),
  readRoles: z.array(readRole),
  invitations: z.array(invitation),
});

export const saveReadRoleInput = z.object({
  name: name.max(40, "Use 40 characters or fewer."),
  unrestricted: z.boolean(),
  memberIds: z.array(id).max(SEAT_LIMIT),
});

export type Member = z.infer<typeof member>;
export type Invitation = z.infer<typeof invitation>;
export type ReadRole = z.infer<typeof readRole>;
export type SaveReadRoleInput = z.infer<typeof saveReadRoleInput>;
export type People = z.infer<typeof people>;
