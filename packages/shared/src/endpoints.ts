import { z } from "zod";
import {
  changeRoleInput,
  createWorkspaceInput,
  editWorkspaceInput,
  installation,
  invitation,
  inviteeInput,
  inviteInput,
  joinInput,
  joinPreview,
  me,
  member,
  people,
  signUpPolicy,
  transferInput,
  workspace,
  workspaceSummary,
} from "./contracts.ts";

interface Endpoint {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: `/api/${string}`;
  input: z.ZodType;
  output: z.ZodType;
}

const nothing = z.null();
const workspacePath = "/api/workspaces/:workspaceId";

/**
 * The browser API. The server registers these and the client calls them, so neither spells a path or
 * a payload twice. Every workspace request names its workspace in the path.
 */
export const endpoints = {
  me: { method: "GET", path: "/api/me", input: nothing, output: me },

  /** Works signed out. */
  signUpPolicy: { method: "GET", path: "/api/sign-ups", input: nothing, output: signUpPolicy },
  editInstallation: {
    method: "PATCH",
    path: "/api/installation",
    input: installation,
    output: installation,
  },

  /**
   * The client picks the ID, so repeating the request returns the same workspace. Repeating it with
   * other values answers `already_created`.
   */
  createWorkspace: {
    method: "PUT",
    path: workspacePath,
    input: createWorkspaceInput,
    output: workspace,
  },
  workspace: { method: "GET", path: workspacePath, input: nothing, output: workspace },
  editWorkspace: {
    method: "PATCH",
    path: workspacePath,
    input: editWorkspaceInput,
    output: workspace,
  },
  transferOwnership: {
    method: "PUT",
    path: `${workspacePath}/owner`,
    input: transferInput,
    output: workspace,
  },

  people: {
    method: "GET",
    path: `${workspacePath}/people`,
    input: nothing,
    output: people,
  },
  changeRole: {
    method: "PATCH",
    path: `${workspacePath}/members/:userId`,
    input: changeRoleInput,
    output: member,
  },
  /** Removing yourself leaves the workspace. */
  removeMember: {
    method: "DELETE",
    path: `${workspacePath}/members/:userId`,
    input: nothing,
    output: nothing,
  },
  /** Emails the member a link to choose a new password. The caller never sees it. */
  sendPasswordReset: {
    method: "POST",
    path: `${workspacePath}/members/:userId/password-reset`,
    input: nothing,
    output: nothing,
  },
  /** Inviting an address again replaces its link, role and expiry. */
  invite: {
    method: "POST",
    path: `${workspacePath}/invitations`,
    input: inviteInput,
    output: invitation,
  },
  /** Replaces the link and expiry, and keeps the role the invitation has now. */
  resendInvitation: {
    method: "POST",
    path: `${workspacePath}/invitations/:invitationId/resend`,
    input: nothing,
    output: invitation,
  },
  revokeInvitation: {
    method: "DELETE",
    path: `${workspacePath}/invitations/:invitationId`,
    input: nothing,
    output: nothing,
  },

  /** Works signed out. The token travels in the body to stay out of server logs. */
  previewInvitation: {
    method: "POST",
    path: "/api/join/preview",
    input: joinInput,
    output: joinPreview,
  },
  /**
   * Creates an account for the invited address, whoever may sign up otherwise. Works signed out and
   * signs nobody in. The emailed token already proves the address.
   */
  signUpInvited: {
    method: "POST",
    path: "/api/join/sign-up",
    input: inviteeInput,
    output: nothing,
  },
  /** Repeating this after joining succeeds and changes nothing. */
  acceptInvitation: {
    method: "POST",
    path: "/api/join",
    input: joinInput,
    output: workspaceSummary,
  },
} as const satisfies Record<string, Endpoint>;
