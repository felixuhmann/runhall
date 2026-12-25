import { zodResolver } from "@hookform/resolvers/zod";
import { PASSWORD_LENGTH, signInInput, signUpInput } from "@company/shared";
import type { SignUps } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Link, useSearchParams } from "react-router";
import type { z } from "zod";
import { ErrorText, Loaded, Notice } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { callAuth, reasonOf } from "@/lib/api";
import { explain } from "@/lib/messages";
import { accountPath, safeNext } from "@/lib/next";
import { meQuery, signUpPolicyQuery } from "@/lib/queries";
import { SendConfirmation } from "@/routes/verify-email";

function useAccountSearch() {
  const [search] = useSearchParams();
  return { next: safeNext(search.get("next")), email: search.get("email") };
}

function Aside({ children }: { children: ReactNode }) {
  return <p className="mt-6 text-nav text-muted">{children}</p>;
}

const textLink = "rounded-sm text-accent underline-offset-4 hover:underline";

export function SignIn() {
  const { next, email } = useAccountSearch();
  const [search] = useSearchParams();
  const client = useQueryClient();
  const policy = useQuery(signUpPolicyQuery);
  const signIn = useMutation({
    mutationFn: (input: z.infer<typeof signInInput>) => callAuth("sign-in/email", input),
    // The router moves on once the account is known.
    onSuccess: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
  const form = useForm({
    resolver: zodResolver(signInInput),
    defaultValues: { email: email ?? "", password: "" },
  });
  const { errors } = form.formState;
  return (
    <>
      <Heading title="Sign in" />
      {search.get("reset") === "done" ? (
        <Notice>Your password is changed. Sign in with the new one.</Notice>
      ) : null}
      <form
        noValidate
        className="mt-8 grid gap-6"
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            signIn.mutate(input);
          })(event)
        }
      >
        <Field label="Email" error={errors.email?.message}>
          {(control) => (
            <Input
              {...control}
              {...form.register("email")}
              type="email"
              autoComplete="email"
              readOnly={email !== null}
            />
          )}
        </Field>
        <Field label="Password" error={errors.password?.message}>
          {(control) => (
            <Input
              {...control}
              {...form.register("password")}
              type="password"
              autoComplete="current-password"
            />
          )}
        </Field>
        {signIn.error ? <ErrorText>{explain(signIn.error)}</ErrorText> : null}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Button type="submit" pending={signIn.isPending}>
            Sign in
          </Button>
          <Link to={accountPath("/forgot-password", next, email)} className={textLink}>
            Forgot your password?
          </Link>
        </div>
      </form>
      {signIn.variables && reasonOf(signIn.error) === "EMAIL_NOT_VERIFIED" ? (
        <SendConfirmation email={signIn.variables.email} next={next} />
      ) : null}
      {policy.data?.signUps === "invited" ? (
        <Aside>New here? Open the link in your invitation to create an account.</Aside>
      ) : (
        <Aside>
          New here?{" "}
          <Link to={accountPath("/sign-up", next, email)} className={textLink}>
            Create an account
          </Link>
        </Aside>
      )}
    </>
  );
}

export function SignUp() {
  const { next } = useAccountSearch();
  const query = useQuery(signUpPolicyQuery);
  return (
    <Loaded query={query}>
      {({ signUps }) =>
        signUps === "invited" ? (
          <>
            <Heading title="You need an invitation" />
            <p className="mt-3 mb-8 text-muted">
              Only invited people can create an account here. Ask a workspace owner or admin to
              invite you, then open the link in the email.
            </p>
            <Link to={accountPath("/sign-in", next)} className={buttonVariants()}>
              Sign in
            </Link>
          </>
        ) : (
          <SignUpForm signUps={signUps} />
        )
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
      <>
        <Heading title="Confirm your email" />
        <p className="mt-3 text-muted wrap-anywhere">
          We sent a link to {signUp.variables.email}. Open it, then sign in.
        </p>
        <SendConfirmation email={signUp.variables.email} next={next} />
      </>
    );
  }
  return (
    <>
      <Heading title="Create your account" />
      {signUps === "first" ? (
        <p className="mt-3 text-muted">
          Nobody runs this installation yet. Confirm your email first and you become its admin.
        </p>
      ) : null}
      <form
        noValidate
        className="mt-8 grid gap-6"
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            signUp.mutate(input);
          })(event)
        }
      >
        <Field label="Name" hint="Teammates see this name." error={errors.name?.message}>
          {(control) => <Input {...control} {...form.register("name")} autoComplete="name" />}
        </Field>
        <Field label="Email" error={errors.email?.message}>
          {(control) => (
            <Input
              {...control}
              {...form.register("email")}
              type="email"
              autoComplete="email"
              readOnly={email !== null}
            />
          )}
        </Field>
        <Field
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
        </Field>
        {signUp.error ? <ErrorText>{explain(signUp.error)}</ErrorText> : null}
        <div>
          <Button type="submit" pending={signUp.isPending}>
            Create account
          </Button>
        </div>
      </form>
      <Aside>
        Already have an account?{" "}
        <Link to={accountPath("/sign-in", next, email)} className={textLink}>
          Sign in
        </Link>
      </Aside>
    </>
  );
}
