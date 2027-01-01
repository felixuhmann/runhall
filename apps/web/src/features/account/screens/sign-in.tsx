import { signInInput } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { LogIn } from "lucide-react";
import { useForm } from "react-hook-form";
import { Link, useSearchParams } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Notice } from "@/components/common/feedback";
import { TextField } from "@/components/common/text-field";
import { FieldGroup } from "@/components/ui/field";
import { useSignIn } from "@/features/account/api/mutations";
import { signUpPolicyQuery } from "@/features/account/api/queries";
import { NeedInvitation, SendConfirmation } from "@/features/account/components/need-invitation";
import { useAccountSearch } from "@/features/account/hooks/use-account-search";
import { accountPath } from "@/features/account/model/next";
import { AccountCard } from "@/features/account/parts/account-frame";
import { explain } from "@/lib/api/explain";
import { reasonOf } from "@/lib/api/refusal";

export function SignIn() {
  const { next, email } = useAccountSearch();
  const [search] = useSearchParams();
  const policy = useQuery(signUpPolicyQuery);
  const signIn = useSignIn();
  const form = useForm({
    resolver: zodResolver(signInInput),
    defaultValues: { email: email ?? "", password: "" },
  });
  const { errors } = form.formState;
  const isUnconfirmed = reasonOf(signIn.error) === "EMAIL_NOT_VERIFIED";
  const isInviteOnly = policy.data?.signUps === "invited";
  if (isUnconfirmed && isInviteOnly) {
    return <NeedInvitation next={next} />;
  }
  return (
    <AccountCard
      title="Sign in"
      footer={
        isInviteOnly ? (
          "New here? Open the link in your invitation to create an account."
        ) : (
          <>
            New here? <Link to={accountPath("/sign-up", next, email)}>Create an account</Link>
          </>
        )
      }
    >
      {search.get("reset") === "done" ? (
        <Notice>Your password is changed. Sign in with the new one.</Notice>
      ) : null}
      <form
        noValidate
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            signIn.mutate({ ...input, password: () => input.password });
          })(event)
        }
      >
        <FieldGroup>
          <TextField
            label="Email"
            error={errors.email?.message}
            {...form.register("email")}
            type="email"
            autoComplete="email"
            readOnly={email !== null}
          />
          <TextField
            label="Password"
            error={errors.password?.message}
            {...form.register("password")}
            type="password"
            autoComplete="current-password"
          />
          {signIn.error ? <ErrorText>{explain(signIn.error)}</ErrorText> : null}
          <PendingButton icon={LogIn} type="submit" pending={signIn.isPending}>
            Sign in
          </PendingButton>
        </FieldGroup>
      </form>
      {signIn.variables && isUnconfirmed ? (
        <SendConfirmation email={signIn.variables.email} next={next} />
      ) : null}
      <p className="text-center text-sm text-muted-foreground">
        <Link
          to={accountPath("/forgot-password", next, email)}
          className="underline-offset-4 hover:underline"
        >
          Forgot your password?
        </Link>
      </p>
    </AccountCard>
  );
}
