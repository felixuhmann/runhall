import { api } from "@company/shared";
import { Hono } from "hono";
import { emailLimits } from "../../app/email-limits.ts";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { invite, resendInvitation, revokeInvitation } from "./invitations.service.ts";
import { changeRole, listPeople, removeMember, transferOwnership } from "./people.service.ts";
import { deleteReadRole, saveReadRole } from "./read-roles.service.ts";
import {
  createWorkspace,
  deleteWorkspace,
  editWorkspace,
  readWorkspace,
} from "./workspaces.service.ts";

const { workspaces, people } = api;

export const workspaceRoutes = new Hono<AppEnv>();

workspaceRoutes.put(
  workspaces.create.path,
  defineHandler(workspaces.create)(({ var: { runtime, actor } }, { param, json }) =>
    createWorkspace(runtime, actor, param.workspaceId, json),
  ),
);
workspaceRoutes.get(
  workspaces.read.path,
  defineHandler(workspaces.read)(({ var: { runtime, actor } }, { param }) =>
    readWorkspace(runtime, actor, param.workspaceId),
  ),
);
workspaceRoutes.patch(
  workspaces.edit.path,
  defineHandler(workspaces.edit)(({ var: { runtime, actor } }, { param, json }) =>
    editWorkspace(runtime, actor, param.workspaceId, json),
  ),
);
workspaceRoutes.delete(
  workspaces.delete.path,
  defineHandler(workspaces.delete)(({ var: { runtime, actor } }, { param }) =>
    deleteWorkspace(runtime, actor, param.workspaceId),
  ),
);
workspaceRoutes.put(
  workspaces.transferOwnership.path,
  defineHandler(workspaces.transferOwnership)(({ var: { runtime, actor } }, { param, json }) =>
    transferOwnership(runtime, actor, { ...param, userId: json.userId }),
  ),
);
workspaceRoutes.get(
  people.list.path,
  defineHandler(people.list)(({ var: { runtime, actor } }, { param }) =>
    listPeople(runtime, actor, param.workspaceId),
  ),
);
workspaceRoutes.patch(
  people.changeRole.path,
  defineHandler(people.changeRole)(({ var: { runtime, actor } }, { param, json }) =>
    changeRole(runtime, actor, param, json.role),
  ),
);
workspaceRoutes.delete(
  people.remove.path,
  defineHandler(people.remove)(({ var: { runtime, actor } }, { param }) =>
    removeMember(runtime, actor, param),
  ),
);
workspaceRoutes.post(
  people.invite.path,
  defineHandler(
    people.invite,
    ...emailLimits(people.invite, ({ json }) => json.email),
  )(({ var: { runtime, actor } }, { param, json }) =>
    invite(runtime, actor, param.workspaceId, json),
  ),
);
workspaceRoutes.post(
  people.resendInvitation.path,
  defineHandler(
    people.resendInvitation,
    ...emailLimits(people.resendInvitation, ({ param }) => param.invitationId),
  )(({ var: { runtime, actor } }, { param }) =>
    resendInvitation(runtime, actor, param.workspaceId, param.invitationId),
  ),
);
workspaceRoutes.delete(
  people.revokeInvitation.path,
  defineHandler(people.revokeInvitation)(({ var: { runtime, actor } }, { param }) =>
    revokeInvitation(runtime, actor, param.workspaceId, param.invitationId),
  ),
);
workspaceRoutes.put(
  people.saveReadRole.path,
  defineHandler(people.saveReadRole)(({ var: { runtime, actor } }, { param, json }) =>
    saveReadRole(runtime, actor, param, json),
  ),
);
workspaceRoutes.delete(
  people.deleteReadRole.path,
  defineHandler(people.deleteReadRole)(({ var: { runtime, actor } }, { param }) =>
    deleteReadRole(runtime, actor, param),
  ),
);
