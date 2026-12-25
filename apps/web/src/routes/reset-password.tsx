import { zodResolver } from "@hookform/resolvers/zod";
import { PASSWORD_LENGTH, requestResetInput, resetPasswordInput } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ErrorText, Notice } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { BackLink } from "@/components/layout";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { callAuth, reasonOf } from "@/lib/api";
import { explain } from "@/lib/messages";
import { accountPath, safeNext } from "@/lib/next";
import { meQuery } from "@/lib/queries";

export function ForgotPassword() {
  const [search] = useSearchParams();
  const next = safeNext(search.get("next"));
  const email = search.get("email");
  const request = useMutation({
    mutationFn: (input: { email: string }) => callAuth("request-password-reset", input),
  });
  const form = useForm({
    resolver: zodResolver(requestResetInput),
    defaultValues: { email: email ?? "" },
  });
  return (
    <>
      <BackLink to={accountPath("/sign-in", next, email)}>Sign in</BackLink>
      <Heading title="Reset your password" />
      <p className="mt-3 text-muted">We email you a link to choose a new one.</p>
      <form
        noValidate
        className="mt-8 grid gap-6"
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            request.mutate(input);
          })(event)
        }
      >
        <Field label="Email" error={form.formState.errors.email?.message}>
          {(control) => (
            <Input {...control} {...form.register("email")} type="email" autoComplete="email" />
          )}
        </Field>
        {request.error ? <ErrorText>{explain(request.error)}</ErrorText> : null}
        <div>
          <Button type="submit" pending={request.isPending}>
            Send link
          </Button>
        </div>
      </form>
      {request.isSuccess ? <Notice>If that address has an account, we sent a link.</Notice> : null}
    </>
  );
}

export function ResetPassword() {
  const [search] = useSearchParams();
  const token = search.get("token");
  const navigate = useNavigate();
  const client = useQueryClient();
  const reset = useMutation({
    mutationFn: (input: { newPassword: string; token: string }) =>
      callAuth("reset-password", input),
    onSuccess: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
  const form = useForm({
    resolver: zodResolver(resetPasswordInput),
    defaultValues: { newPassword: "" },
  });
  const reason = reasonOf(reset.error);
  if (!token || reason === "INVALID_TOKEN" || reason === "USER_NOT_FOUND") {
    return (
      <>
        <Heading title="This link does not work" />
        <p className="mt-3 mb-8 text-muted">It may have expired or been used already.</p>
        <Link to="/forgot-password" className={buttonVariants()}>
          Send a new link
        </Link>
      </>
    );
  }
  return (
    <>
      <Heading title="Choose a new password" />
      <p className="mt-3 text-muted">This signs you out everywhere.</p>
      <form
        noValidate
        className="mt-8 grid gap-6"
        onSubmit={(event) =>
          void form.handleSubmit(({ newPassword }) => {
            reset.mutate(
              { newPassword, token },
              { onSuccess: () => void navigate("/sign-in?reset=done", { replace: true }) },
            );
          })(event)
        }
      >
        <Field
          label="New password"
          hint={`At least ${PASSWORD_LENGTH.min} characters.`}
          error={form.formState.errors.newPassword?.message}
        >
          {(control) => (
            <Input
              {...control}
              {...form.register("newPassword")}
              type="password"
              autoComplete="new-password"
            />
          )}
        </Field>
        {reset.error ? <ErrorText>{explain(reset.error)}</ErrorText> : null}
        <div>
          <Button type="submit" pending={reset.isPending}>
            Save password
          </Button>
        </div>
      </form>
    </>
  );
}
