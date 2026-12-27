import { z } from "zod";

/** Roles an owner or admin can hand out. Ownership moves only by transfer. */
export const memberRole = z.enum(["admin", "member"]);
export type MemberRole = z.infer<typeof memberRole>;

export const role = z.enum(["owner", ...memberRole.options]);
export type Role = z.infer<typeof role>;

export type Action =
  | "workspace.edit"
  | "workspace.transfer"
  | "workspace.delete"
  | "people.manage"
  | "roles.manage"
  | "servers.manage"
  | "models.manage"
  | "spending.read";

/** What a person may do in a workspace. Reading needs membership and no listed action. */
const allowed: Record<Action, Array<Role>> = {
  "workspace.edit": ["owner", "admin"],
  "workspace.transfer": ["owner"],
  "workspace.delete": ["owner"],
  "people.manage": ["owner", "admin"],
  // Whoever fills a role decides who reads its pages, and admins cannot read every page.
  "roles.manage": ["owner"],
  "servers.manage": ["owner", "admin"],
  "models.manage": ["owner"],
  "spending.read": ["owner", "admin"],
};

export function can(held: Role, action: Action): boolean {
  return allowed[action].includes(held);
}
