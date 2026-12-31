import type { Me } from "@company/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { LogIn, Send } from "lucide-react";
import { useSearchParams } from "react-router";
import { AccountCard, StillSignedIn } from "@/features/account/parts/account-frame";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded, Notice } from "@/components/common/feedback";
import { callAuth, reasonOf } from "@/lib/api/call";
import { explain } from "@/lib/messages";
import { accountPath, useAccountSearch } from "@/features/account/model/next";
import { verifyQuery } from "@/lib/queries";

/** Sends another confirmation link. The answer is the same for an address without an account. */
export function SendConfirmation({ email, next }: { email: string; next: string }) {
  const resend = useMutation({
    mutationFn: () => callAuth("send-verification-email", { email, callbackURL: next }),
  });
  return (
    <>
      <PendingButton
        icon={Send}
        variant="outline"
        pending={resend.isPending}
        onClick={() => {
          resend.mutate();
        }}
      >
        Send a new link
      </PendingButton>
      {resend.error ? <ErrorText>{explain(resend.error)}</ErrorText> : null}
      {resend.isSuccess ? <Notice>We sent a new link. Check your spam folder too.</Notice> : null}
    </>
  );
}

/** Someone who signed up while anyone could, and confirms after that ended, lands here too. */
export function NeedInvitation({ next }: { next: string }) {
  return (
    <AccountCard
      title="You need an invitation"
      description="Only invited people can create an account here. Ask a workspace owner or admin to invite you, then open the link in the email."
    >
      {/* Loads anew, because the sign-in screen itself shows this after a refused try. */}
      <LinkButton icon={LogIn} reloadDocument to={accountPath("/sign-in", next)}>
        Sign in
      </LinkButton>
    </AccountCard>
  );
}

const deadLink = new Set(["TOKEN_EXPIRED", "INVALID_TOKEN", "USER_NOT_FOUND"]);

export function VerifyEmail({ me }: { me: Me | null }) {
  const [search] = useSearchParams();
  const { next } = useAccountSearch();
  const signIn = accountPath("/sign-in", next);
  const query = useQuery(verifyQuery(search.get("token") ?? ""));
  const reason = reasonOf(query.error) ?? "";
  if (reason === "invite_only") {
    return <NeedInvitation next={next} />;
  }
  if (deadLink.has(reason)) {
    return (
      <AccountCard
        title="This link does not work"
        description="It may have expired. Sign in to get a new one."
      >
        <LinkButton icon={LogIn} to={signIn}>
          Sign in
        </LinkButton>
      </AccountCard>
    );
  }
  return (
    <Loaded query={query}>
      {() =>
        me ? (
          <StillSignedIn title="Email confirmed" me={me} next={signIn} />
        ) : (
          <AccountCard title="Email confirmed" description="Sign in with the password you chose.">
            <LinkButton icon={LogIn} to={signIn}>
              Sign in
            </LinkButton>
          </AccountCard>
        )
      }
    </Loaded>
  );
}
