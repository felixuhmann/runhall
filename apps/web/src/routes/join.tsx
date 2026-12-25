import { zodResolver } from "@hookform/resolvers/zod";
import { PASSWORD_LENGTH, endpoints, inviteeInput } from "@company/shared";
import type { Me, WorkspaceSummary } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useParams } from "react-router";
import { SignOut } from "@/components/account-frame";
import { ErrorText, Loaded, Unavailable } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { ActionRow, Panel } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { call, callAuth, codeOf } from "@/lib/api";
import { explain, roleAccess, roleName } from "@/lib/messages";
import { accountPath } from "@/lib/next";
import { joinQuery, meQuery } from "@/lib/queries";

export function Join({ me }: { me: Me | null }) {
  const { workspaceId = "", token = "" } = useParams();
  if (me?.workspaces.some(({ id }) => id === workspaceId)) {
    return <Navigate to={`/w/${workspaceId}/inbox`} replace />;
  }
  return <Invited me={me} workspaceId={workspaceId} token={token} />;
}

function Invited({
  me,
  workspaceId,
  token,
}: {
  me: Me | null;
  workspaceId: string;
  token: string;
}) {
  const query = useQuery(joinQuery(workspaceId, token));
  const here = `/join/${workspaceId}/${token}`;
  if (!me && codeOf(query.error) === "not_found") {
    return (
      <>
        <Unavailable />
        <p className="mt-8 text-muted">
          If you already joined,{" "}
          <Link to={accountPath("/sign-in", here)} className="rounded-sm text-accent underline">
            sign in
          </Link>{" "}
          to open the workspace.
        </p>
      </>
    );
  }
  return (
    <Loaded query={query}>
      {(preview) => (
        <>
          <Heading title={`Join ${preview.workspaceName}`} />
          <p className="mt-3 text-muted wrap-anywhere">For {preview.email}</p>
          <Panel icon={Mail} title={preview.workspaceName}>
            You are invited as {preview.role === "admin" ? "an admin" : "a member"}.
          </Panel>
          <div className="mt-4">
            <ActionRow title={roleName[preview.role]} text={roleAccess[preview.role]} />
          </div>
          <div className="mt-10">
            <NextStep me={me} email={preview.email} link={{ workspaceId, token }} here={here} />
          </div>
        </>
      )}
    </Loaded>
  );
}

interface InvitationLink {
  workspaceId: string;
  token: string;
}

/** Once the account lists the workspace, Join sends the person there. */
function useJoin<Input>(mutationFn: (input: Input) => Promise<WorkspaceSummary>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
}

const accountInput = inviteeInput.pick({ name: true, password: true });

/** Creates the invited account, signs in and joins in one step. */
function JoinAsNewAccount({
  email,
  link,
  here,
}: {
  email: string;
  link: InvitationLink;
  here: string;
}) {
  const join = useJoin(async (input: { name: string; password: string }) => {
    await call(endpoints.signUpInvited, {}, { ...link, ...input });
    await callAuth("sign-in/email", { email, password: input.password });
    return await call(endpoints.acceptInvitation, {}, link);
  });
  const form = useForm({
    resolver: zodResolver(accountInput),
    defaultValues: { name: "", password: "" },
  });
  const { errors } = form.formState;
  return (
    <>
      <form
        noValidate
        className="grid gap-6"
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            join.mutate(input);
          })(event)
        }
      >
        <Field label="Name" hint="Teammates see this name." error={errors.name?.message}>
          {(control) => <Input {...control} {...form.register("name")} autoComplete="name" />}
        </Field>
        <Field label="Email">
          {(control) => (
            <Input {...control} type="email" autoComplete="username" value={email} readOnly />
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
        {join.error ? <ErrorText>{explain(join.error)}</ErrorText> : null}
        <div>
          <Button type="submit" pending={join.isPending}>
            Create account and join
          </Button>
        </div>
      </form>
      <p className="mt-6 text-nav text-muted">
        Already have an account?{" "}
        <Link
          to={accountPath("/sign-in", here, email)}
          className="rounded-sm text-accent underline-offset-4 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </>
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
    return <JoinAsNewAccount email={email} link={link} here={here} />;
  }
  if (me.user.email.toLowerCase() !== email.toLowerCase()) {
    return (
      <>
        <p className="mb-6 wrap-anywhere">
          This invitation is for {email}. You are signed in as {me.user.email}. Sign out, then
          continue with {email}.
        </p>
        <SignOut stay />
      </>
    );
  }
  return (
    <>
      <Button
        pending={accept.isPending}
        onClick={() => {
          accept.mutate(undefined);
        }}
      >
        Accept invitation
      </Button>
      {accept.error ? <ErrorText>{explain(accept.error)}</ErrorText> : null}
    </>
  );
}
