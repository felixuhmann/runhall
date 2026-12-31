import type { JoinPreview, WorkspaceSummary } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { Problem } from "../../platform/problem.ts";
import { hashToken } from "../../platform/token.ts";
import { isLive } from "../workspaces/invitations.rules.ts";
import { roleOf } from "../workspaces/workspaces.rules.ts";
import { summarize } from "../workspaces/workspaces.service.ts";

interface Link {
  workspaceId: string;
  token: string;
}

export function previewInvitation(
  { database }: Runtime,
  { workspaceId, token }: Link,
): Promise<JoinPreview> {
  return database.inWorkspace({ workspaceId }, async (records) => {
    const workspace = await records.workspaces.find();
    const invitation = await records.invitations.find({ tokenHash: hashToken(token) });
    if (!workspace || !invitation || !isLive(invitation, new Date())) {
      throw new Problem("not_found");
    }
    return { workspaceName: workspace.name, email: invitation.email, role: invitation.role };
  });
}

/** The link reached the invited inbox, so it proves the address without a second email. */
export async function signUpInvited(
  runtime: Runtime,
  { name, password, ...link }: Link & { name: string; password: string },
): Promise<null> {
  const { email } = await previewInvitation(runtime, link);
  await runtime.auth.createConfirmed({ name, email, password });
  return null;
}

/** The way in for someone who is not a member yet. It takes the same lock as the gate. */
export function acceptInvitation(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, token }: Link,
): Promise<WorkspaceSummary> {
  return database.inWorkspace({ userId: actor.id, workspaceId }, async (records) => {
    await records.lock();
    const workspace = await records.workspaces.find();
    if (!workspace) {
      throw new Problem("not_found");
    }
    const invitation = await records.invitations.find({ tokenHash: hashToken(token) });
    if (!invitation || !isLive(invitation, new Date())) {
      const membership = await records.members.find(actor.id);
      if (!membership) {
        throw new Problem("not_found");
      }
      return summarize(workspace, roleOf(workspace, membership));
    }
    if (invitation.email !== actor.email) {
      throw new Problem("wrong_account");
    }
    // Needs no look at the seats, because a live invitation has held this one since it was sent.
    await records.invitations.remove(invitation.id);
    await records.members.add(actor.id, invitation.role);
    await records.workspaces.record(actor.id, {
      kind: "member.joined",
      detail: { invitationId: invitation.id, role: invitation.role },
    });
    return summarize(workspace, invitation.role);
  });
}
