import { endpoints } from "@company/shared";
import type { Me } from "@company/shared";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { call, codeOf, reasonOf, verifyEmail } from "./api.ts";

const meKey = ["me"];

/** Resolves to null when signed out. */
export const meQuery = queryOptions({
  queryKey: meKey,
  queryFn: async ({ client, signal }): Promise<Me | null> => {
    const before = client.getQueryData<Me | null>(meKey);
    const now = await call(endpoints.me, {}, null, signal).catch((error: unknown) => {
      if (codeOf(error) === "unauthenticated") {
        return null;
      }
      throw error;
    });
    if (before && before.user.id !== now?.user.id) {
      dropWorkspaces(client);
    }
    return now;
  },
});

/** Who can create an account. Works signed out. */
export const signUpPolicyQuery = queryOptions({
  queryKey: ["sign-ups"],
  queryFn: ({ signal }) => call(endpoints.signUpPolicy, {}, null, signal),
});

export const workspaceQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [workspaceId, "workspace"],
    queryFn: ({ signal }) => call(endpoints.workspace, { workspaceId }, null, signal),
  });

export const peopleQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [workspaceId, "people"],
    queryFn: ({ signal }) => call(endpoints.people, { workspaceId }, null, signal),
  });

export const joinQuery = (workspaceId: string, token: string) =>
  queryOptions({
    queryKey: [workspaceId, "join", token],
    queryFn: ({ signal }) => call(endpoints.previewInvitation, {}, { workspaceId, token }, signal),
  });

export const verifyQuery = (token: string) =>
  queryOptions({
    queryKey: ["verify", token],
    queryFn: () => verifyEmail(token),
    staleTime: Infinity,
    retry: (count, error) => reasonOf(error) === undefined && count < 2,
  });

/** Forgets every workspace, or every workspace except `keep`. */
export function dropWorkspaces(client: QueryClient, keep?: string) {
  client.removeQueries({
    predicate: ({ queryKey: [scope] }) => scope !== meKey[0] && scope !== keep,
  });
}

/** A change to one workspace. Reloads it afterwards, also on failure: `mail_failed` saves first. */
export function useChange<Output, Input = void>(
  workspaceId: string,
  mutationFn: (input: Input) => Promise<Output>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => {
      void client.invalidateQueries({ queryKey: [workspaceId] });
      void client.invalidateQueries({ queryKey: meKey });
    },
  });
}

export async function forgetAccount(client: QueryClient) {
  await client.cancelQueries();
  dropWorkspaces(client);
  client.getMutationCache().clear();
  client.setQueryData(meKey, null);
}

export function createClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: "always",
        retry: (count, error) => codeOf(error) === undefined && count < 2,
      },
      mutations: { networkMode: "always" },
    },
    queryCache: new QueryCache({
      onError: (error, { queryKey }) => {
        const code = codeOf(error);
        if (code === "unauthenticated") {
          void forgetAccount(client);
        }
        if (code === "not_found" && queryKey[1] !== "join") {
          void client.invalidateQueries({ queryKey: meKey });
          if (queryKey[1] !== "workspace") {
            void client.invalidateQueries({ queryKey: [queryKey[0], "workspace"] });
          }
        }
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        if (codeOf(error) === "unauthenticated") {
          void forgetAccount(client);
        }
      },
    }),
  });
  return client;
}

const sessionChannel = "runhall-session";

/** Tells every open tab, including this one, that the session ended. */
export function announceSignOut() {
  const channel = new BroadcastChannel(sessionChannel);
  channel.postMessage("signed-out");
  channel.close();
}

export function onSignOut(listener: () => void): () => void {
  const channel = new BroadcastChannel(sessionChannel);
  channel.addEventListener("message", listener);
  return () => {
    channel.close();
  };
}
