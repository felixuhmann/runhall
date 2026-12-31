import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import {
  changeRoleInput,
  invitation,
  inviteInput,
  member,
  people,
  readRole,
  saveReadRoleInput,
} from "./people.ts";
import { createWorkspaceInput, editWorkspaceInput, transferInput, workspace } from "./workspace.ts";

const readRolePath = `${workspacePath}/roles/:roleId` as const;

export const workspacesEndpoints = {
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
  /** Deletes everything in it for good. */
  deleteWorkspace: { method: "DELETE", path: workspacePath, input: nothing, output: nothing },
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

  /** The client picks the ID of a new role. Answers `role_exists` when another one has the name. */
  saveReadRole: {
    method: "PUT",
    path: readRolePath,
    input: saveReadRoleInput,
    output: readRole,
  },
  /**
   * Whoever read a page only through this role loses it. Answers `role_held` with the names of the
   * agents that read with it or are edited by it, and deletes nothing.
   */
  deleteReadRole: { method: "DELETE", path: readRolePath, input: nothing, output: nothing },
} as const satisfies Endpoints;
