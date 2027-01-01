import type { QueryClient } from "@tanstack/react-query";
import { MutationObserver, useMutation, useQueryClient } from "@tanstack/react-query";
import { workspaceKey, meKey } from "./keys.ts";

/** Loads the workspace again once a change to it is over. */
const reloadsAfter = (client: QueryClient, workspaceId: string) => ({
  onSettled: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: workspaceKey(workspaceId) }),
      client.invalidateQueries({ queryKey: meKey }),
    ]),
});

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
    ...reloadsAfter(client, workspaceId),
  });
}

/**
 * For a place that changes many things, such as a list. Each change waits in the queue that `queueOf`
 * names for it, so those of different things go out together.
 */
export function useChangeOfMany<Output, Input>(
  workspaceId: string,
  mutationFn: (input: Input) => Promise<Output>,
  queueOf: (input: Input) => string,
) {
  const client = useQueryClient();
  return {
    mutateAsync: async (input: Input) => {
      const change = new MutationObserver(client, {
        mutationFn,
        scope: { id: queueOf(input) },
        ...reloadsAfter(client, workspaceId),
      });
      try {
        return await change.mutate(input);
      } finally {
        // Otherwise the cache keeps it for ever.
        change.reset();
      }
    },
  };
}

/** The queue of everything that changes one thing, such as a project, wherever someone changes it. */
export const editsOf = (id: string) => `edits of ${id}`;

/**
 * For every change that sends a key, a token, a header, a password or a code. The cache keeps what a
 * change is called with for five minutes. This one it drops once the form is gone and the change is over.
 */
export const secretInput = { gcTime: 0 };

/** A change to one workspace that sends something secret. */
export function useSecretChange<Output, Input>(
  workspaceId: string,
  mutationFn: (input: Input) => Promise<Output>,
) {
  const client = useQueryClient();
  return useMutation({ mutationFn, ...secretInput, ...reloadsAfter(client, workspaceId) });
}

/**
 * A change that someone confirmed and that waits for the others in its `queue`. A mutation that waits
 * takes over whatever its component gives it at the next render, so everything that was confirmed goes
 * along as its input. `sent` is that input while the change is on its way, for the screen to show.
 */
export function useConfirmedChange<Output, Input>(
  workspaceId: string,
  send: (input: Input) => Promise<Output>,
  input: Input,
  queue: string,
) {
  const { mutateAsync, reset, isPending, error, variables } = useChange(
    workspaceId,
    (confirmed: { send: typeof send; input: Input }) => confirmed.send(confirmed.input),
    queue,
  );
  return {
    mutateAsync: () => mutateAsync({ send, input }),
    reset,
    isPending,
    error,
    sent: isPending ? variables?.input : undefined,
  };
}

export const reloadWorkspace = (client: QueryClient, workspaceId: string) =>
  client.invalidateQueries({ queryKey: workspaceKey(workspaceId) });
