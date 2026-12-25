import { zodResolver } from "@hookform/resolvers/zod";
import { PASSWORD_LENGTH, signInInput, signUpInput } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Link, useSearchParams } from "react-router";
import { ErrorText, Notice } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { callAuth } from "@/lib/api";
import { explain } from "@/lib/messages";
import { accountPath, safeNext } from "@/lib/next";
import { meQuery } from "@/lib/queries";

/** Signs in, then loads the account. The router moves on once the account is known. */
function useSession(path: "sign-in/email" | "sign-up/email") {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, string>) => callAuth(path, input),
    onSuccess: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
}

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
  const signIn = useSession("sign-in/email");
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
      <Aside>
        New here?{" "}
        <Link to={accountPath("/sign-up", next, email)} className={textLink}>
          Create an account
        </Link>
      </Aside>
    </>
  );
}

export function SignUp() {
  const { next, email } = useAccountSearch();
  const signUp = useSession("sign-up/email");
  const form = useForm({
    resolver: zodResolver(signUpInput),
    defaultValues: { name: "", email: email ?? "", password: "" },
  });
  const { errors } = form.formState;
  return (
    <>
      <Heading title="Create your account" />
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
