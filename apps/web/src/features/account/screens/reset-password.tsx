import { PASSWORD_LENGTH, requestResetInput, resetPasswordInput } from "@company/shared";
import type { Me } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Send } from "lucide-react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { ErrorText, Notice } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { callAuth } from "@/features/account/api/auth";
import { meQuery } from "@/features/account/api/queries";
import { accountPath, useAccountSearch } from "@/features/account/model/next";
import { AccountCard, StillSignedIn } from "@/features/account/parts/account-frame";
import { explain } from "@/lib/api/explain";
import { reasonOf } from "@/lib/api/refusal";

export function ForgotPassword() {
  const { next, email } = useAccountSearch();
  const request = useMutation({
    mutationFn: (input: { email: string }) => callAuth("request-password-reset", input),
  });
  const form = useForm({
    resolver: zodResolver(requestResetInput),
    defaultValues: { email: email ?? "" },
  });
  return (
    <AccountCard
      title="Reset your password"
      description="We email you a link to choose a new one."
      footer={<Link to={accountPath("/sign-in", next, email)}>Back to sign in</Link>}
    >
      <form
        noValidate
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            request.mutate(input);
          })(event)
        }
      >
        <FieldGroup>
          <FormField label="Email" error={form.formState.errors.email?.message}>
            {(control) => (
              <Input {...control} {...form.register("email")} type="email" autoComplete="email" />
            )}
          </FormField>
          {request.error ? <ErrorText>{explain(request.error)}</ErrorText> : null}
          <PendingButton icon={Send} type="submit" pending={request.isPending}>
            Send link
          </PendingButton>
        </FieldGroup>
      </form>
      {request.isSuccess ? <Notice>If that address has an account, we sent a link.</Notice> : null}
    </AccountCard>
  );
}

const afterReset = "/sign-in?reset=done";

export function ResetPassword({ me }: { me: Me | null }) {
  const [search] = useSearchParams();
  const token = search.get("token");
  const client = useQueryClient();
  const navigate = useNavigate();
  const reset = useMutation({
    mutationFn: (input: { newPassword: string; token: string }) =>
      callAuth("reset-password", input),
    // Resetting your own password ends your session. Whoever is still signed in is someone else.
    onSuccess: async () => {
      await client.refetchQueries({ queryKey: meQuery.queryKey });
      if (!client.getQueryData(meQuery.queryKey)) {
        void navigate(afterReset, { replace: true });
      }
    },
  });
  const form = useForm({
    resolver: zodResolver(resetPasswordInput),
    defaultValues: { newPassword: "" },
  });
  const reason = reasonOf(reset.error);
  if (!token || reason === "INVALID_TOKEN" || reason === "USER_NOT_FOUND") {
    return (
      <AccountCard
        title="This link does not work"
        description="It may have expired or been used already."
      >
        <LinkButton icon={Send} to="/forgot-password">
          Send a new link
        </LinkButton>
      </AccountCard>
    );
  }
  if (reset.isSuccess && me) {
    return <StillSignedIn title="The password is changed" me={me} next={afterReset} />;
  }
  return (
    <AccountCard title="Choose a new password" description="This signs you out everywhere.">
      <form
        noValidate
        onSubmit={(event) =>
          void form.handleSubmit(({ newPassword }) => {
            reset.mutate({ newPassword, token });
          })(event)
        }
      >
        <FieldGroup>
          <FormField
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
          </FormField>
          {reset.error ? <ErrorText>{explain(reset.error)}</ErrorText> : null}
          <PendingButton icon={Check} type="submit" pending={reset.isPending}>
            Save password
          </PendingButton>
        </FieldGroup>
      </form>
    </AccountCard>
  );
}
