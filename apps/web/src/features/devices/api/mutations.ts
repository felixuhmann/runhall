import { api } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { meQuery } from "@/features/account/api/queries";
import { call } from "@/lib/api/call";
import { secretInput, useChange } from "@/lib/api/use-change";
import { deviceRequestQuery } from "./queries.ts";

/** Asks a device how much of its plans is left. */
export const useRefreshDevice = (workspaceId: string, deviceId: string) =>
  useChange(workspaceId, () => call(api.devices.refresh, { param: { workspaceId, deviceId } }));

export const useDisconnectDevice = (workspaceId: string, deviceId: string) =>
  useChange(workspaceId, () => call(api.devices.disconnect, { param: { workspaceId, deviceId } }));

/** Shows what is left after a refusal: another account, fewer workspaces or no request at all. */
const reloadRequest = (client: QueryClient, requestId: string) =>
  Promise.all([
    client.refetchQueries({ queryKey: meQuery.queryKey }),
    client.refetchQueries({ queryKey: deviceRequestQuery(requestId).queryKey }),
  ]);

/** `onOtherAccount` runs when it was refused and somebody else is signed in by now. */
export function useAllowDevice(
  requestId: string,
  userId: string,
  { onAllowed, onOtherAccount }: { onAllowed: (into: string) => void; onOtherAccount: () => void },
) {
  const client = useQueryClient();
  return useMutation({
    ...secretInput,
    mutationFn: ({ workspaceId, code }: { workspaceId: string; code: string }) =>
      call(api.devices.allow, { param: { workspaceId }, json: { requestId, code, userId } }),
    onSuccess: (_, { workspaceId }) => {
      onAllowed(workspaceId);
    },
    onError: async () => {
      await reloadRequest(client, requestId);
      if (client.getQueryData(meQuery.queryKey)?.user.id !== userId) {
        onOtherAccount();
      }
    },
  });
}

export function useRefuseDevice(requestId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => call(api.devices.refuse, { param: { requestId } }),
    onSuccess: () => reloadRequest(client, requestId),
  });
}
