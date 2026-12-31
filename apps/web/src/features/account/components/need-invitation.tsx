import { useMutation } from "@tanstack/react-query";
import { LogIn, Send } from "lucide-react";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { ErrorText, Notice } from "@/components/common/feedback";
import { callAuth } from "@/features/account/api/auth";
import { accountPath } from "@/features/account/model/next";
import { AccountCard } from "@/features/account/parts/account-frame";
import { explain } from "@/lib/api/explain";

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
