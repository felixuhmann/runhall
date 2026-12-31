import type { MemberRole } from "@company/shared";

type Connection = {
  connectionId: string;
  name: string;
  address: string;
  models: Array<string>;
};

/** The access history of a workspace. Details never hold a token, a key or what a page says. */
export type WorkspaceEvent =
  | { kind: "workspace.created"; detail: { name: string; timeZone: string } }
  | {
      kind: "workspace.edited";
      detail: { name: string; timeZone: string; issuePrefix: string };
    }
  | { kind: "ownership.transferred"; detail: { from: string; to: string } }
  | {
      kind: "invitation.sent";
      detail: { invitationId: string; email: string; role: MemberRole };
    }
  | { kind: "invitation.revoked"; detail: { invitationId: string; email: string } }
  | { kind: "member.joined"; detail: { invitationId: string; role: MemberRole } }
  | { kind: "member.role_changed"; detail: { userId: string; from: MemberRole; to: MemberRole } }
  | { kind: "member.removed"; detail: { userId: string } }
  /** Without the amount, which is for the owner, admins and the person. */
  | { kind: "member.budget_changed"; detail: { userId: string; isOn: boolean } }
  | {
      kind: "role.saved";
      detail: { roleId: string; name: string; unrestricted: boolean; memberIds: Array<string> };
    }
  | { kind: "role.deleted"; detail: { roleId: string; name: string } }
  /** Both lists are null when everyone can read the page. */
  | {
      kind: "page.access_changed";
      detail: { pageId: string; readerIds: Array<string> | null; roleIds: Array<string> | null };
    }
  | { kind: "page.trashed"; detail: { pageId: string } }
  | { kind: "page.restored"; detail: { pageId: string } }
  | {
      kind: "agent.created" | "agent.changed" | "agent.deleted";
      detail: { agentId: string; name: string };
    }
  | { kind: "agent.shared" | "agent.unshared"; detail: { agentId: string; userIds: Array<string> } }
  | {
      kind: "agent.roles_changed";
      detail: { agentId: string; reads: Array<string>; edits: Array<string> };
    }
  /** `userId` owns the thread now. `from` gave up their place for that, or is null. */
  | {
      kind: "thread.assigned";
      detail: { conversationId: string; userId: string; from: string | null };
    }
  /** Without its name, because a Mine skill is hidden from everyone else. */
  | {
      kind: "skill.archived" | "skill.unarchived" | "skill.shared";
      detail: { skillId: string };
    }
  | { kind: "models.connection_saved"; detail: Connection }
  | { kind: "models.connection_removed"; detail: Connection }
  | {
      kind: "models.model_added" | "models.model_removed" | "models.default_model_picked";
      detail: { connectionId: string; name: string; address: string; model: string };
    }
  /** Without the amount, which is for the owner only. */
  | {
      kind: "models.budget_changed";
      detail: { connectionId: string; name: string; address: string; isOn: boolean };
    };
