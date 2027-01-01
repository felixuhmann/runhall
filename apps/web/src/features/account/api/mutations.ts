import { api } from "@company/shared";
import type {
  WorkspaceSummary,
  createWorkspaceInput,
  signInInput,
  signUpInput,
} from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { useOneAtATime } from "@/hooks/use-one-at-a-time";
import { call } from "@/lib/api/call";
import { codeOf, reasonOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";
import { callAuth } from "./auth.ts";
import { meQuery } from "./queries.ts";
import { signInHere, signedOutHere } from "./session.ts";

/**
 * The cache keeps what a change is called with, also after the screen is gone. So each change here gets
 * a password in a function.
 */
type Hidden<Input extends { password: string }> = Omit<Input, "password"> & {
  password: () => string;
};

/** Agents need to know what time it is for this person. */
export const saveTimeZone = (timeZone: string) =>
  call(api.accounts.setTimeZone, { json: { timeZone } });

export function useSignIn() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ email, password }: Hidden<z.infer<typeof signInInput>>) =>
      signInHere({ email, password: password() }),
    // The router moves on once the account is known.
    onSuccess: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
}

/** `next` is where the link in the email leads. */
export const useSignUp = (next: string) =>
  useOneAtATime(
    useMutation({
      mutationFn: ({ password, ...input }: Hidden<z.infer<typeof signUpInput>>) =>
        callAuth("sign-up/email", { ...input, password: password(), callbackURL: next }),
    }),
  );

/** Sends another confirmation link. */
export const useSendConfirmation = (email: string, next: string) =>
  useOneAtATime(
    useMutation({
      mutationFn: () => callAuth("send-verification-email", { email, callbackURL: next }),
    }),
  );

export const useSendReset = () =>
  useOneAtATime(
    useMutation({
      mutationFn: (input: { email: string }) => callAuth("request-password-reset", input),
    }),
  );

/** Resetting your own password ends your session. Whoever is still signed in is someone else. */
export function useResetPassword(onSignedOut: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: () => { newPassword: string; token: string }) =>
      callAuth("reset-password", input()),
    onSuccess: async () => {
      await client.refetchQueries({ queryKey: meQuery.queryKey });
      if (!client.getQueryData(meQuery.queryKey)) {
        onSignedOut();
      }
    },
  });
}

/** `onEnded` runs before this window forgets the account, and `onSignedOut` afterwards. */
export function useSignOut({
  onEnded,
  onSignedOut,
  onError,
}: {
  onEnded: () => void;
  onSignedOut: () => void;
  onError: (error: Error) => void;
}) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => callAuth("sign-out", {}),
    onSuccess: async () => {
      onEnded();
      await signedOutHere(client);
      onSignedOut();
    },
    onError,
  });
}

export const useCreateWorkspace = (workspaceId: string) =>
  useChange(workspaceId, (input: z.infer<typeof createWorkspaceInput>) =>
    call(api.workspaces.create, { param: { workspaceId }, json: input }),
  );

export interface InvitationLink {
  workspaceId: string;
  token: string;
}

/**
 * Once the account lists the workspace, Join sends the person there. Reads it after a failure too,
 * since signing in or joining may have worked although the answer got lost.
 */
function useJoining<Input>(mutationFn: (input: Input) => Promise<WorkspaceSummary>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
}

export const useJoin = (link: InvitationLink) =>
  useJoining(() => call(api.accounts.acceptInvitation, { json: link }));

/** Creates the invited account, signs in and joins in one step. */
export const useSignUpInvited = (email: string, link: InvitationLink) =>
  useJoining(async ({ name, password: hidden }: Hidden<{ name: string; password: string }>) => {
    const password = hidden();
    // An earlier try may have been cut off after this step. The same password then signs in.
    const taken = await call(api.accounts.signUpInvited, {
      json: { ...link, name, password },
    }).catch((error: unknown) => {
      if (codeOf(error) !== "already_registered") {
        throw error;
      }
      return error;
    });
    await signInHere({ email, password }).catch((error: unknown) => {
      throw taken && reasonOf(error) === "INVALID_EMAIL_OR_PASSWORD" ? taken : error;
    });
    return await call(api.accounts.acceptInvitation, { json: link });
  });
