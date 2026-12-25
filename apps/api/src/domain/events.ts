import type { MemberRole, WorkspaceKind } from "@company/shared";

/** The access history of a workspace. Details never hold a token. */
export type WorkspaceEvent =
  | { kind: "workspace.created"; detail: { kind: WorkspaceKind; name: string; timeZone: string } }
  | { kind: "workspace.edited"; detail: { name: string; timeZone: string } }
  | { kind: "ownership.transferred"; detail: { from: string; to: string } }
  | {
      kind: "invitation.sent";
      detail: { invitationId: string; email: string; role: MemberRole };
    }
  | { kind: "invitation.revoked"; detail: { invitationId: string; email: string } }
  | { kind: "member.joined"; detail: { invitationId: string; role: MemberRole } }
  | { kind: "member.role_changed"; detail: { userId: string; from: MemberRole; to: MemberRole } }
  | { kind: "member.removed"; detail: { userId: string } };
