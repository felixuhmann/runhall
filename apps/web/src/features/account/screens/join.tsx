import { PASSWORD_LENGTH, endpoints, inviteeInput } from "@company/shared";
import type { Me, WorkspaceSummary } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, UserPlus } from "lucide-react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useParams } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { joinQuery, meQuery } from "@/features/account/api/queries";
import { signInHere } from "@/features/account/api/session";
import { accountPath } from "@/features/account/model/next";
import { AccountCard, SignOutButton } from "@/features/account/parts/account-frame";
import { roleAccess, roleName } from "@/features/workspace/model/wording";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf, reasonOf } from "@/lib/api/refusal";

export function Join({ me }: { me: Me | null }) {
  const { workspaceId = "", token = "" } = useParams();
  const query = useQuery(joinQuery(workspaceId, token));
  const here = `/join/${workspaceId}/${token}`;
  const isUsedUp = codeOf(query.error) === "not_found";
  const isMember = me?.workspaces.some(({ id }) => id === workspaceId);
  if (isMember && (isUsedUp || query.data?.email === me?.user.email)) {
    return <Navigate to={`/w/${workspaceId}/inbox`} replace />;
  }
  if (!me && isUsedUp) {
    return (
      <AccountCard
        title="This item is unavailable"
        description="The link may have expired, or you may not have access."
        footer={
          <>
            If you already joined, <Link to={accountPath("/sign-in", here)}>sign in</Link> to open
            the workspace.
          </>
        }
      />
    );
  }
  return (
    <Loaded query={query}>
      {({ workspaceName, email, role }) => (
        <AccountCard
          title={`Join ${workspaceName}`}
          description={`${email} is invited as ${role === "admin" ? "an admin" : "a member"}. ${roleName[role]}: ${roleAccess[role]}`}
          footer={
            me ? null : (
              <>
                Already have an account?{" "}
                <Link to={accountPath("/sign-in", here, email)}>Sign in</Link>
              </>
            )
          }
        >
          <NextStep me={me} email={email} link={{ workspaceId, token }} here={here} />
        </AccountCard>
      )}
    </Loaded>
  );
}

interface InvitationLink {
  workspaceId: string;
  token: string;
}

/**
 * Once the account lists the workspace, Join sends the person there. Reads it after a failure too,
 * since signing in or joining may have worked although the answer got lost.
 */
function useJoin<Input>(mutationFn: (input: Input) => Promise<WorkspaceSummary>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
}

const accountInput = inviteeInput.pick({ name: true, password: true });

/** Creates the invited account, signs in and joins in one step. */
function JoinAsNewAccount({ email, link }: { email: string; link: InvitationLink }) {
  const join = useJoin(async (input: { name: string; password: string }) => {
    // An earlier try may have been cut off after this step. The same password then signs in.
    const taken = await call(endpoints.signUpInvited, {}, { ...link, ...input }).catch(
      (error: unknown) => {
        if (codeOf(error) !== "already_registered") {
          throw error;
        }
        return error;
      },
    );
    await signInHere({ email, password: input.password }).catch((error: unknown) => {
      throw taken && reasonOf(error) === "INVALID_EMAIL_OR_PASSWORD" ? taken : error;
    });
    return await call(endpoints.acceptInvitation, {}, link);
  });
  const form = useForm({
    resolver: zodResolver(accountInput),
    defaultValues: { name: "", password: "" },
  });
  const { errors } = form.formState;
  return (
    <form
      noValidate
      onSubmit={(event) =>
        void form.handleSubmit((input) => {
          join.mutate(input);
        })(event)
      }
    >
      <FieldGroup>
        <FormField label="Name" hint="Teammates see this name." error={errors.name?.message}>
          {(control) => <Input {...control} {...form.register("name")} autoComplete="name" />}
        </FormField>
        <FormField label="Email">
          {(control) => (
            <Input {...control} type="email" autoComplete="username" value={email} readOnly />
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
        {join.error ? <ErrorText>{explain(join.error)}</ErrorText> : null}
        <PendingButton icon={UserPlus} type="submit" pending={join.isPending}>
          Create account and join
        </PendingButton>
      </FieldGroup>
    </form>
  );
}

function NextStep({
  me,
  email,
  link,
  here,
}: {
  me: Me | null;
  email: string;
  link: InvitationLink;
  here: string;
}) {
  const accept = useJoin(() => call(endpoints.acceptInvitation, {}, link));
  if (!me) {
    return <JoinAsNewAccount email={email} link={link} />;
  }
  if (me.user.email !== email) {
    return (
      <>
        <p className="wrap-anywhere">
          This invitation is for {email}. You are signed in as {me.user.email}. Sign out, then
          continue with {email}.
        </p>
        <SignOutButton next={here} />
      </>
    );
  }
  return (
    <>
      <PendingButton
        icon={Check}
        pending={accept.isPending}
        onClick={() => {
          accept.mutate(undefined);
        }}
      >
        Accept invitation
      </PendingButton>
      {accept.error ? <ErrorText>{explain(accept.error)}</ErrorText> : null}
    </>
  );
}
