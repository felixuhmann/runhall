import { endpoints } from "@company/shared";
import type { Me, WorkspaceSummary } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { Link, Navigate, useParams } from "react-router";
import { SignOut } from "@/components/account-frame";
import { ErrorText, Loaded, Unavailable } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { ActionRow, Panel } from "@/components/layout";
import { Button, buttonVariants } from "@/components/ui/button";
import { call, codeOf } from "@/lib/api";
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
            <NextStep
              me={me}
              email={preview.email}
              here={here}
              accept={() => call(endpoints.acceptInvitation, {}, { workspaceId, token })}
            />
          </div>
        </>
      )}
    </Loaded>
  );
}

function NextStep({
  me,
  email,
  here,
  accept: mutationFn,
}: {
  me: Me | null;
  email: string;
  here: string;
  accept: () => Promise<WorkspaceSummary>;
}) {
  const client = useQueryClient();
  const accept = useMutation({
    mutationFn,
    // Once the account lists the workspace, Join sends the person there.
    onSuccess: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
  if (!me) {
    return (
      <>
        <p className="mb-6">Create an account or sign in to accept.</p>
        <div className="flex flex-wrap gap-3">
          <Link to={accountPath("/sign-up", here, email)} className={buttonVariants()}>
            Create account
          </Link>
          <Link
            to={accountPath("/sign-in", here, email)}
            className={buttonVariants({ variant: "outline" })}
          >
            Sign in
          </Link>
        </div>
      </>
    );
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
          accept.mutate();
        }}
      >
        Accept invitation
      </Button>
      {accept.error ? <ErrorText>{explain(accept.error)}</ErrorText> : null}
    </>
  );
}
