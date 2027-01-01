import { requestResetInput } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Send } from "lucide-react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Notice } from "@/components/common/feedback";
import { TextField } from "@/components/common/text-field";
import { FieldGroup } from "@/components/ui/field";
import { useSendReset } from "@/features/account/api/mutations";
import { useAccountSearch } from "@/features/account/hooks/use-account-search";
import { accountPath } from "@/features/account/model/next";
import { AccountCard } from "@/features/account/parts/account-frame";
import { explain } from "@/lib/api/explain";

export function ForgotPassword() {
  const { next, email } = useAccountSearch();
  const request = useSendReset();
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
          <TextField
            label="Email"
            error={form.formState.errors.email?.message}
            {...form.register("email")}
            type="email"
            autoComplete="email"
          />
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
