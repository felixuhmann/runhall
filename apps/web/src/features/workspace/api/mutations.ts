import { api, endpoints } from "@company/shared";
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
import { call } from "@/lib/api/call";
import { sendAndShow } from "@/lib/api/send-and-show";
import { useChange } from "@/lib/api/use-change";
import { workspaceQuery } from "./queries.ts";

export const useInvite = (workspaceId: string) =>
  useChange(workspaceId, (input: z.infer<typeof inviteInput>) =>
    call(endpoints.invite, { workspaceId }, input),
  );

export const useResendInvitation = (workspaceId: string, invitationId: string) =>
  useChange(workspaceId, () =>
    call(endpoints.resendInvitation, { workspaceId, invitationId }, null),
  );

export const useRevokeInvitation = (workspaceId: string, invitationId: string) =>
  useChange(workspaceId, () =>
    call(endpoints.revokeInvitation, { workspaceId, invitationId }, null),
  );

/** Creates a role or changes it. The ID is known before it is saved, so sending it again adds none. */
export const useSaveRole = (workspaceId: string, roleId: string) =>
  useChange(workspaceId, (input: SaveReadRoleInput) =>
    call(endpoints.saveReadRole, { workspaceId, roleId }, input),
  );

export const useDeleteRole = (workspaceId: string, roleId: string) =>
  useChange(workspaceId, () => call(endpoints.deleteReadRole, { workspaceId, roleId }, null));

export const useChangeRole = (workspaceId: string, userId: string, role: MemberRole) =>
  useChange(workspaceId, () => call(endpoints.changeRole, { workspaceId, userId }, { role }));

export const useSendPasswordReset = (workspaceId: string, userId: string) =>
  useChange(workspaceId, () =>
    call(api.accounts.sendPasswordReset, { param: { workspaceId, userId } }),
  );

export const useTransferOwnership = (workspaceId: string, userId: string) =>
  useChange(workspaceId, () => call(endpoints.transferOwnership, { workspaceId }, { userId }));

export const useRemoveMember = (workspaceId: string, userId: string) =>
  useChange(workspaceId, () => call(endpoints.removeMember, { workspaceId, userId }, null));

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
      call(endpoints.editWorkspace, { workspaceId }, input),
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
  useEnding(workspaceId, () => call(endpoints.removeMember, { workspaceId, userId }, null));

export const useDeleteWorkspace = (workspaceId: string) =>
  useEnding(workspaceId, () => call(endpoints.deleteWorkspace, { workspaceId }, null));

export function useEditInstallation(openSignUps: boolean) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => call(api.accounts.editInstallation, { json: { openSignUps } }),
    // Also after a failure, since the change may have arrived even if the answer did not.
    onSettled: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
}
