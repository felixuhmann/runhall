import { inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import {
  changeRoleInput,
  invitation,
  inviteInput,
  member,
  people as peopleList,
  readRole,
  saveReadRoleInput,
} from "./people.ts";
import { createWorkspaceInput, editWorkspaceInput, transferInput, workspace } from "./workspace.ts";

const readRolePath = `${workspacePath}/roles/:roleId` as const;
const ofMember = inWorkspace.extend({ userId: id });
const ofInvitation = inWorkspace.extend({ invitationId: id });
const ofRole = inWorkspace.extend({ roleId: id });

export const workspaces = {
  /**
   * The client picks the ID, so repeating the request returns the same workspace. Repeating it with
   * other values answers `already_created`.
   */
  create: {
    method: "PUT",
    path: workspacePath,
    param: inWorkspace,
    json: createWorkspaceInput,
    response: workspace,
  },
  read: { method: "GET", path: workspacePath, param: inWorkspace, response: workspace },
  edit: {
    method: "PATCH",
    path: workspacePath,
    param: inWorkspace,
    json: editWorkspaceInput,
    response: workspace,
  },
  /** Deletes everything in it for good. */
  delete: { method: "DELETE", path: workspacePath, param: inWorkspace, response: nothing },
  transferOwnership: {
    method: "PUT",
    path: `${workspacePath}/owner`,
    param: inWorkspace,
    json: transferInput,
    response: workspace,
  },
} as const satisfies Contracts;

export const people = {
  list: {
    method: "GET",
    path: `${workspacePath}/people`,
    param: inWorkspace,
    response: peopleList,
  },
  changeRole: {
    method: "PATCH",
    path: `${workspacePath}/members/:userId`,
    param: ofMember,
    json: changeRoleInput,
    response: member,
  },
  /** Removing yourself leaves the workspace. */
  remove: {
    method: "DELETE",
    path: `${workspacePath}/members/:userId`,
    param: ofMember,
    response: nothing,
  },
  /** Inviting an address again replaces its link, role and expiry. */
  invite: {
    method: "POST",
    path: `${workspacePath}/invitations`,
    param: inWorkspace,
    json: inviteInput,
    response: invitation,
  },
  /** Replaces the link and expiry, and keeps the role the invitation has now. */
  resendInvitation: {
    method: "POST",
    path: `${workspacePath}/invitations/:invitationId/resend`,
    param: ofInvitation,
    response: invitation,
  },
  revokeInvitation: {
    method: "DELETE",
    path: `${workspacePath}/invitations/:invitationId`,
    param: ofInvitation,
    response: nothing,
  },

  /** The client picks the ID of a new role. Answers `role_exists` when another one has the name. */
  saveReadRole: {
    method: "PUT",
    path: readRolePath,
    param: ofRole,
    json: saveReadRoleInput,
    response: readRole,
  },
  /**
   * Whoever read a page only through this role loses it. Answers `role_held` with the names of the
   * agents that read with it or are edited by it, and deletes nothing.
   */
  deleteReadRole: { method: "DELETE", path: readRolePath, param: ofRole, response: nothing },
} as const satisfies Contracts;
