import { api } from "@company/shared";
import type { Me } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { meKey } from "@/lib/api/keys";
import { codeOf, reasonOf } from "@/lib/api/refusal";
import { verifyEmail } from "./auth.ts";
import { dropWorkspaces } from "./session.ts";

/** Resolves to null when signed out. */
export const meQuery = queryOptions({
  queryKey: meKey,
  queryFn: async ({ client, signal }): Promise<Me | null> => {
    const before = client.getQueryData<Me | null>(meKey);
    const now = await call(api.accounts.me, {}, { signal }).catch((error: unknown) => {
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
  queryFn: ({ signal }) => call(api.accounts.signUpPolicy, {}, { signal }),
});

export const joinQuery = (workspaceId: string, token: string) =>
  queryOptions({
    queryKey: ["join", workspaceId, token],
    queryFn: ({ signal }) =>
      call(api.accounts.previewInvitation, { json: { workspaceId, token } }, { signal }),
  });

export const verifyQuery = (token: string) =>
  queryOptions({
    queryKey: ["verify", token],
    queryFn: () => verifyEmail(token),
    staleTime: Infinity,
    retry: (count, error) => reasonOf(error) === undefined && count < 2,
  });
