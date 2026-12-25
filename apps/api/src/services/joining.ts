import { SEAT_LIMIT } from "@company/shared";
import type { JoinPreview, WorkspaceSummary } from "@company/shared";
import { roleOf } from "../domain/access.ts";
import { isLive } from "../domain/invitation.ts";
import { hashToken } from "../domain/token.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";
import { summarize } from "./workspaces.ts";

interface Link {
  workspaceId: string;
  token: string;
}

export function previewInvitation(
  { database }: Runtime,
  { workspaceId, token }: Link,
): Promise<JoinPreview> {
  return database.inWorkspace({ workspaceId }, async (records) => {
    const workspace = await records.workspace();
    const invitation = await records.invitation({ tokenHash: hashToken(token) });
    if (!workspace || !invitation || !isLive(invitation)) {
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
    const workspace = await records.workspace();
    if (!workspace) {
      throw new Problem("not_found");
    }
    const invitation = await records.invitation({ tokenHash: hashToken(token) });
    if (!invitation || !isLive(invitation)) {
      const membership = await records.member(actor.id);
      if (!membership) {
        throw new Problem("not_found");
      }
      return summarize(workspace, roleOf(workspace, membership));
    }
    if (invitation.email !== actor.email) {
      throw new Problem("wrong_account");
    }
    if ((await records.members()).length >= SEAT_LIMIT) {
      throw new Problem("seats_full");
    }
    await records.removeInvitation(invitation.id);
    await records.addMember(actor.id, invitation.role);
    await records.record(actor.id, {
      kind: "member.joined",
      detail: { invitationId: invitation.id, role: invitation.role },
    });
    return summarize(workspace, invitation.role);
  });
}
