import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { ErrorText, Loaded, Notice } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { Button, buttonVariants } from "@/components/ui/button";
import { callAuth, reasonOf } from "@/lib/api";
import { explain } from "@/lib/messages";
import { accountPath, safeNext } from "@/lib/next";
import { verifyQuery } from "@/lib/queries";

/** Sends another confirmation link. The answer is the same for an address without an account. */
export function SendConfirmation({ email, next }: { email: string; next: string }) {
  const resend = useMutation({
    mutationFn: () => callAuth("send-verification-email", { email, callbackURL: next }),
  });
  return (
    <div className="mt-8">
      <Button
        variant="outline"
        pending={resend.isPending}
        onClick={() => {
          resend.mutate();
        }}
      >
        Send a new link
      </Button>
      {resend.error ? <ErrorText>{explain(resend.error)}</ErrorText> : null}
      {resend.isSuccess ? <Notice>We sent a new link. Check your spam folder too.</Notice> : null}
    </div>
  );
}

const deadLink = new Set(["TOKEN_EXPIRED", "INVALID_TOKEN", "USER_NOT_FOUND"]);

export function VerifyEmail() {
  const [search] = useSearchParams();
  const signIn = accountPath("/sign-in", safeNext(search.get("next")));
  const query = useQuery(verifyQuery(search.get("token") ?? ""));
  if (deadLink.has(reasonOf(query.error) ?? "")) {
    return (
      <>
        <Heading title="This link does not work" />
        <p className="mt-3 mb-8 text-muted">It may have expired. Sign in to get a new one.</p>
        <Link to={signIn} className={buttonVariants()}>
          Sign in
        </Link>
      </>
    );
  }
  return (
    <Loaded query={query}>
      {() => (
        <>
          <Heading title="Email confirmed" />
          <p className="mt-3 mb-8 text-muted">Sign in with the password you chose.</p>
          <Link to={signIn} className={buttonVariants()}>
            Sign in
          </Link>
        </>
      )}
    </Loaded>
  );
}
