import type { MemberRole } from "@company/shared";
import type { ReactElement } from "react";
import { EmailLayout } from "../../platform/email-layout.tsx";

export interface Email {
  subject: string;
  body: ReactElement;
}

export const confirmEmail = ({ url }: { url: string }): Email => ({
  subject: "Confirm your email for Runhall",
  body: (
    <EmailLayout
      preview="Then sign in with the password you chose."
      title="Confirm your email"
      action={{ label: "Confirm email", url }}
      footnote="If you did not create a Runhall account, ignore this email."
    >
      Confirm that this is your address, then sign in with the password you chose. The link expires
      in an hour.
    </EmailLayout>
  ),
});

export const resetPassword = ({ url }: { url: string }): Email => ({
  subject: "Reset your Runhall password",
  body: (
    <EmailLayout
      preview="The link works once and expires in an hour."
      title="Choose a new password"
      action={{ label: "Choose a password", url }}
      footnote="If you did not expect this, ignore this email. Your password stays the same."
    >
      This link works once and expires in an hour. Choosing a new password signs you out everywhere.
    </EmailLayout>
  ),
});

export const existingAccount = ({ url }: { url: string }): Email => ({
  subject: "You already have a Runhall account",
  body: (
    <EmailLayout
      preview="Someone tried to create another one with this address."
      title="You already have an account"
      action={{ label: "Sign in", url }}
      footnote="If this was not you, ignore this email. Nothing has changed."
    >
      Someone tried to create a Runhall account with this address, and it already has one. If it was
      you, sign in or choose a new password.
    </EmailLayout>
  ),
});

/** For someone who signs up again before confirming the address. */
export const finishSignUp = ({ url }: { url: string }): Email => ({
  subject: "Finish creating your Runhall account",
  body: (
    <EmailLayout
      preview="Choose your password to confirm this address."
      title="Finish creating your account"
      action={{ label: "Choose a password", url }}
      footnote="If you did not create a Runhall account, ignore this email."
    >
      Someone signed up with this address more than once. If it was you, choose the password you
      want to use. That also confirms your address. The link works once and expires in an hour.
    </EmailLayout>
  ),
});

/** Takes names that already went through `plain`. */
export const invitationEmail = ({
  inviter,
  workspace,
  role,
  email,
  days,
  url,
}: {
  inviter: string;
  workspace: string;
  role: MemberRole;
  email: string;
  days: number;
  url: string;
}): Email => ({
  subject: `Join ${workspace} on Runhall`,
  body: (
    <EmailLayout
      preview={`${inviter} invited you.`}
      title={`Join ${workspace}`}
      action={{ label: "Accept invitation", url }}
      footnote={`This invitation is for ${email}. If you did not expect it, ignore this email.`}
    >
      {inviter} invited you to join {workspace} on Runhall as{" "}
      {role === "admin" ? "an admin" : "a member"}. The link expires in {days} days.
    </EmailLayout>
  ),
});
