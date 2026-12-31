import type { QueryClient } from "@tanstack/react-query";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { workspaceKey, meKey } from "./keys.ts";

/**
 * A change to one workspace. Reloads it afterwards, also on failure: `mail_failed` saves first.
 * Changes in the same `queue` run one after another.
 */
export function useChange<Output, Input = void>(
  workspaceId: string,
  mutationFn: (input: Input) => Promise<Output>,
  queue?: string,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    ...(queue ? { scope: { id: queue } } : null),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: workspaceKey(workspaceId) }),
        client.invalidateQueries({ queryKey: meKey }),
      ]),
  });
}

export const reloadWorkspace = (client: QueryClient, workspaceId: string) =>
  client.invalidateQueries({ queryKey: workspaceKey(workspaceId) });
