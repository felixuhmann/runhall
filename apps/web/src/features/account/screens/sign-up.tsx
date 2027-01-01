import { PASSWORD_LENGTH, signUpInput } from "@company/shared";
import type { SignUps } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { TextField } from "@/components/common/text-field";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useSignUp } from "@/features/account/api/mutations";
import { signUpPolicyQuery } from "@/features/account/api/queries";
import { NeedInvitation, SendConfirmation } from "@/features/account/components/need-invitation";
import { useAccountSearch } from "@/features/account/hooks/use-account-search";
import { accountPath } from "@/features/account/model/next";
import { AccountCard } from "@/features/account/parts/account-frame";
import { explain } from "@/lib/api/explain";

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
  const [sentTo, setSentTo] = useState<string | null>(null);
  if (sentTo !== null) {
    return (
      <AccountCard
        title="Confirm your email"
        description={`We sent a link to ${sentTo}. Open it, then sign in.`}
      >
        <SendConfirmation email={sentTo} next={next} />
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
      <AccountForm email={email} next={next} onSent={setSentTo} />
    </AccountCard>
  );
}

/** Goes as soon as the account is there, and what was typed goes with it. */
function AccountForm({
  email,
  next,
  onSent,
}: {
  /** The address of an invitation, which stays as it is. */
  email: string | null;
  next: string;
  onSent: (email: string) => void;
}) {
  const signUp = useSignUp(next);
  const form = useForm({
    resolver: zodResolver(signUpInput),
    defaultValues: { name: "", email: email ?? "", password: "" },
  });
  const { errors } = form.formState;
  return (
    <form
      noValidate
      onSubmit={(event) =>
        void form.handleSubmit((input) => {
          signUp.mutate(input, {
            onSuccess: () => {
              onSent(input.email);
            },
          });
        })(event)
      }
    >
      <FieldGroup>
        <FormField label="Name" hint="Teammates see this name." error={errors.name?.message}>
          {(control) => <Input {...control} {...form.register("name")} autoComplete="name" />}
        </FormField>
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
          hint={`At least ${PASSWORD_LENGTH.min} characters.`}
          error={errors.password?.message}
          {...form.register("password")}
          type="password"
          autoComplete="new-password"
        />
        {signUp.error ? <ErrorText>{explain(signUp.error)}</ErrorText> : null}
        <PendingButton icon={UserPlus} type="submit" pending={signUp.isPending}>
          Create account
        </PendingButton>
      </FieldGroup>
    </form>
  );
}
