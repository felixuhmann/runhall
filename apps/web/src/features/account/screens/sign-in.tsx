import { PASSWORD_LENGTH, signInInput, signUpInput } from "@company/shared";
import type { SignUps } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LogIn, UserPlus } from "lucide-react";
import { useForm } from "react-hook-form";
import { Link, useSearchParams } from "react-router";
import type { z } from "zod";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded, Notice } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { callAuth } from "@/features/account/api/auth";
import { meQuery, signUpPolicyQuery } from "@/features/account/api/queries";
import { signInHere } from "@/features/account/api/session";
import { NeedInvitation, SendConfirmation } from "@/features/account/components/need-invitation";
import { accountPath, useAccountSearch } from "@/features/account/model/next";
import { AccountCard } from "@/features/account/parts/account-frame";
import { explain } from "@/lib/api/explain";
import { reasonOf } from "@/lib/api/refusal";

export function SignIn() {
  const { next, email } = useAccountSearch();
  const [search] = useSearchParams();
  const client = useQueryClient();
  const policy = useQuery(signUpPolicyQuery);
  const signIn = useMutation({
    mutationFn: (input: z.infer<typeof signInInput>) => signInHere(input),
    // The router moves on once the account is known.
    onSuccess: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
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
            signIn.mutate(input);
          })(event)
        }
      >
        <FieldGroup>
          <FormField label="Email" error={errors.email?.message}>
            {(control) => (
              <Input
                {...control}
                {...form.register("email")}
                type="email"
                autoComplete="email"
                readOnly={email !== null}
              />
            )}
          </FormField>
          <FormField label="Password" error={errors.password?.message}>
            {(control) => (
              <Input
                {...control}
                {...form.register("password")}
                type="password"
                autoComplete="current-password"
              />
            )}
          </FormField>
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

export function SignUp() {
  const { next } = useAccountSearch();
  const query = useQuery(signUpPolicyQuery);
  return (
    <Loaded query={query}>
      {({ signUps }) =>
        signUps === "invited" ? <NeedInvitation next={next} /> : <SignUpForm signUps={signUps} />
      }
    </Loaded>
  );
}

function SignUpForm({ signUps }: { signUps: Exclude<SignUps, "invited"> }) {
  const { next, email } = useAccountSearch();
  const signUp = useMutation({
    mutationFn: (input: z.infer<typeof signUpInput>) =>
      callAuth("sign-up/email", { ...input, callbackURL: next }),
  });
  const form = useForm({
    resolver: zodResolver(signUpInput),
    defaultValues: { name: "", email: email ?? "", password: "" },
  });
  const { errors } = form.formState;
  if (signUp.isSuccess) {
    return (
      <AccountCard
        title="Confirm your email"
        description={`We sent a link to ${signUp.variables.email}. Open it, then sign in.`}
      >
        <SendConfirmation email={signUp.variables.email} next={next} />
      </AccountCard>
    );
  }
  return (
    <AccountCard
      title="Create your account"
      description={
        signUps === "first"
          ? "Nobody runs this installation yet. Confirm your email first and you become its admin."
          : null
      }
      footer={
        <>
          Already have an account? <Link to={accountPath("/sign-in", next, email)}>Sign in</Link>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            signUp.mutate(input);
          })(event)
        }
      >
        <FieldGroup>
          <FormField label="Name" hint="Teammates see this name." error={errors.name?.message}>
            {(control) => <Input {...control} {...form.register("name")} autoComplete="name" />}
          </FormField>
          <FormField label="Email" error={errors.email?.message}>
            {(control) => (
              <Input
                {...control}
                {...form.register("email")}
                type="email"
                autoComplete="email"
                readOnly={email !== null}
              />
            )}
          </FormField>
          <FormField
            label="Password"
            hint={`At least ${PASSWORD_LENGTH.min} characters.`}
            error={errors.password?.message}
          >
            {(control) => (
              <Input
                {...control}
                {...form.register("password")}
                type="password"
                autoComplete="new-password"
              />
            )}
          </FormField>
          {signUp.error ? <ErrorText>{explain(signUp.error)}</ErrorText> : null}
          <PendingButton icon={UserPlus} type="submit" pending={signUp.isPending}>
            Create account
          </PendingButton>
        </FieldGroup>
      </form>
    </AccountCard>
  );
}
