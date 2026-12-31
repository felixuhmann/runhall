import type { MemberRole, Role } from "@company/shared";

export function roleOf(
  workspace: { ownerId: string },
  membership: { userId: string; role: MemberRole },
): Role {
  return workspace.ownerId === membership.userId ? "owner" : membership.role;
}
