import { PASSWORD_LENGTH, resetPasswordInput } from "@company/shared";
import type { Me } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Send } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useSearchParams } from "react-router";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { TextField } from "@/components/common/text-field";
import { FieldGroup } from "@/components/ui/field";
import { useResetPassword } from "@/features/account/api/mutations";
import { AccountCard, StillSignedIn } from "@/features/account/parts/account-frame";
import { useGoOn } from "@/hooks/use-go-on";
import { explain } from "@/lib/api/explain";
import { reasonOf } from "@/lib/api/refusal";

const afterReset = "/sign-in?reset=done";

/** The refusals that say that the link is no good. */
const unusable = new Set<unknown>(["INVALID_TOKEN", "USER_NOT_FOUND"]);

export function ResetPassword({ me }: { me: Me | null }) {
  const [search] = useSearchParams();
  const token = search.get("token");
  const [outcome, setOutcome] = useState<"changed" | "unusable" | null>(null);
  if (!token || outcome === "unusable") {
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
  if (outcome === "changed" && me) {
    return <StillSignedIn title="The password is changed" me={me} next={afterReset} />;
  }
  return (
    <AccountCard title="Choose a new password" description="This signs you out everywhere.">
      <NewPasswordForm
        token={token}
        onChanged={() => {
          setOutcome("changed");
        }}
        onUnusable={() => {
          setOutcome("unusable");
        }}
      />
    </AccountCard>
  );
}

/** Goes as soon as the link is used up, and the password and the token go with it. */
function NewPasswordForm({
  token,
  onChanged,
  onUnusable,
}: {
  token: string;
  onChanged: () => void;
  onUnusable: () => void;
}) {
  const goOn = useGoOn();
  const reset = useResetPassword(() => {
    goOn(afterReset, { replace: true });
  });
  const form = useForm({
    resolver: zodResolver(resetPasswordInput),
    defaultValues: { newPassword: "" },
  });
  return (
    <form
      noValidate
      onSubmit={(event) =>
        void form.handleSubmit(({ newPassword }) => {
          reset.mutate(
            { newPassword, token },
            {
              onSuccess: onChanged,
              onError: (error) => {
                if (unusable.has(reasonOf(error))) {
                  onUnusable();
                }
              },
            },
          );
        })(event)
      }
    >
      <FieldGroup>
        <TextField
          label="New password"
          hint={`At least ${PASSWORD_LENGTH.min} characters.`}
          error={form.formState.errors.newPassword?.message}
          {...form.register("newPassword")}
          type="password"
          autoComplete="new-password"
        />
        {reset.error ? <ErrorText>{explain(reset.error)}</ErrorText> : null}
        <PendingButton icon={Check} type="submit" pending={reset.isPending}>
          Save password
        </PendingButton>
      </FieldGroup>
    </form>
  );
}
