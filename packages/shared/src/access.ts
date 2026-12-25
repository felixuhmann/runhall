import { z } from "zod";

export const workspaceKind = z.enum(["team", "private"]);
export type WorkspaceKind = z.infer<typeof workspaceKind>;

/** Roles an owner or admin can hand out. Ownership moves only by transfer. */
export const memberRole = z.enum(["admin", "member"]);
export type MemberRole = z.infer<typeof memberRole>;

export const role = z.enum(["owner", ...memberRole.options]);
export type Role = z.infer<typeof role>;

export type Action = "workspace.edit" | "workspace.transfer" | "people.manage" | "models.manage";

/** What a person may do in a workspace. Reading needs membership and no listed action. */
const allowed: Record<Action, { roles: Array<Role>; kinds: Array<WorkspaceKind> }> = {
  "workspace.edit": { roles: ["owner", "admin"], kinds: ["team", "private"] },
  "workspace.transfer": { roles: ["owner"], kinds: ["team"] },
  "people.manage": { roles: ["owner", "admin"], kinds: ["team"] },
  // A model endpoint receives restricted pages, which admins cannot read.
  "models.manage": { roles: ["owner"], kinds: ["team", "private"] },
};

export function can(access: { role: Role; kind: WorkspaceKind }, action: Action): boolean {
  const rule = allowed[action];
  return rule.roles.includes(access.role) && rule.kinds.includes(access.kind);
}
