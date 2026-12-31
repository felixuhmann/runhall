import { api } from "@company/shared";
import type { AccountAction, serverInput, toolSignInInput } from "@company/shared";
import type { z } from "zod";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";

export const addServer = (
  workspaceId: string,
  serverId: string,
  input: z.input<typeof serverInput>,
) => call(api.toolServers.add, { param: { workspaceId, serverId }, json: input });

export const useRemoveServer = (workspaceId: string, serverId: string) =>
  useChange(workspaceId, () => call(api.toolServers.remove, { param: { workspaceId, serverId } }));

/** Connects an account, or says what it needs for that. */
export const connectAccount = (
  workspaceId: string,
  serverId: string,
  input: z.input<typeof toolSignInInput>,
) => call(api.toolServers.connect, { param: { workspaceId, serverId }, json: input });

/** Null while nobody chose what to do with the account. It then changes nothing. */
export const useChangeAccount = (
  workspaceId: string,
  serverId: string,
  input: AccountAction | null,
) =>
  useChange(workspaceId, async () => {
    if (input) {
      await call(api.toolServers.changeAccount, { param: { workspaceId, serverId }, json: input });
    }
  });

/** `parts` are the IDs of what someone saw that goes with it. */
export const useRemovePlugin = (workspaceId: string, pluginId: string, parts: Array<string>) =>
  useChange(workspaceId, () =>
    call(api.plugins.remove, { param: { workspaceId, pluginId }, json: { parts } }),
  );
