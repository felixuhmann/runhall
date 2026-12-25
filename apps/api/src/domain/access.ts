import type { MemberRole, Role } from "@company/shared";

export function roleOf(
  workspace: { ownerId: string },
  membership: { userId: string; role: MemberRole },
): Role {
  return workspace.ownerId === membership.userId ? "owner" : membership.role;
}

/**
 * Whether this person decides who reads a page they can already read. The home page stays open to
 * everyone.
 */
export function canManageAccess(
  page: { id: string; createdBy: string },
  workspace: { id: string },
  person: { userId: string; role: Role },
): boolean {
  return page.id !== workspace.id && (page.createdBy === person.userId || person.role !== "member");
}
