import { api } from "@company/shared";
import type {
  MemberRole,
  SaveReadRoleInput,
  Workspace,
  editWorkspaceInput,
  inviteInput,
} from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { meQuery } from "@/features/account/api/queries";
import { useOneAtATime } from "@/hooks/use-one-at-a-time";
import { call } from "@/lib/api/call";
import { sendAndShow } from "@/lib/api/send-and-show";
import { useChange } from "@/lib/api/use-change";
import { workspaceQuery } from "./queries.ts";

export const useInvite = (workspaceId: string) =>
  useOneAtATime(
    useChange(workspaceId, (input: z.infer<typeof inviteInput>) =>
      call(api.people.invite, { param: { workspaceId }, json: input }),
    ),
  );

export const useResendInvitation = (workspaceId: string, invitationId: string) =>
  useOneAtATime(
    useChange(workspaceId, () =>
      call(api.people.resendInvitation, { param: { workspaceId, invitationId } }),
    ),
  );

export const useRevokeInvitation = (workspaceId: string, invitationId: string) =>
  useChange(workspaceId, () =>
    call(api.people.revokeInvitation, { param: { workspaceId, invitationId } }),
  );

/** Creates a role or changes it. The ID is known before it is saved, so sending it again adds none. */
export const useSaveRole = (workspaceId: string, roleId: string) =>
  useChange(workspaceId, (input: SaveReadRoleInput) =>
    call(api.people.saveReadRole, { param: { workspaceId, roleId }, json: input }),
  );

export const useDeleteRole = (workspaceId: string, roleId: string) =>
  useChange(workspaceId, () => call(api.people.deleteReadRole, { param: { workspaceId, roleId } }));

export const useChangeRole = (workspaceId: string, userId: string, role: MemberRole) =>
  useChange(workspaceId, () =>
    call(api.people.changeRole, { param: { workspaceId, userId }, json: { role } }),
  );

export const useSendPasswordReset = (workspaceId: string, userId: string) =>
  useOneAtATime(
    useChange(workspaceId, () =>
      call(api.accounts.sendPasswordReset, { param: { workspaceId, userId } }),
    ),
  );

export const useTransferOwnership = (workspaceId: string, userId: string) =>
  useChange(workspaceId, () =>
    call(api.workspaces.transferOwnership, { param: { workspaceId }, json: { userId } }),
  );

export const useRemoveMember = (workspaceId: string, userId: string) =>
  useChange(workspaceId, () => call(api.people.remove, { param: { workspaceId, userId } }));

type Details = z.infer<typeof editWorkspaceInput>;

/**
 * `onSaved` gets how the workspace is now, before everything loads again, and what stood in the form
 * when this change was sent. Another one can be sent before the answer to it is here.
 */
export function useEditWorkspace(
  workspaceId: string,
  onSaved: (newest: Workspace, sent: Details) => void,
) {
  const client = useQueryClient();
  return useChange(workspaceId, async ({ input, sent }: { input: Details; sent: Details }) => {
    const query = workspaceQuery(workspaceId);
    const saved = await sendAndShow(client, query, () =>
      call(api.workspaces.edit, { param: { workspaceId }, json: input }),
    );
    onSaved(client.getQueryData(query.queryKey) ?? saved, sent);
  });
}

/** For what ends someone's access, so it does not load the workspace again unless it was refused. */
function useEnding<Output>(workspaceId: string, mutationFn: () => Promise<Output>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    // Also after a failure, since the request may have arrived even if the answer did not.
    onSettled: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
    onError: () => client.invalidateQueries({ queryKey: workspaceQuery(workspaceId).queryKey }),
  });
}

/** `userId` is who is signed in. */
export const useLeaveWorkspace = (workspaceId: string, userId: string) =>
  useEnding(workspaceId, () => call(api.people.remove, { param: { workspaceId, userId } }));

export const useDeleteWorkspace = (workspaceId: string) =>
  useEnding(workspaceId, () => call(api.workspaces.delete, { param: { workspaceId } }));

export function useEditInstallation(openSignUps: boolean) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => call(api.accounts.editInstallation, { json: { openSignUps } }),
    // Also after a failure, since the change may have arrived even if the answer did not.
    onSettled: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
}
