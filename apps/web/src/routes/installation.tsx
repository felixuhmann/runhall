import { endpoints } from "@company/shared";
import type { Me } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Confirm } from "@/components/confirm";
import { ErrorText, Unavailable } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { ActionRow, BackLink } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { call } from "@/lib/api";
import { explain } from "@/lib/messages";
import { meQuery } from "@/lib/queries";

/** Settings for everyone on this server. They stay out of any one workspace's settings. */
export function InstallationSettings({ me }: { me: Me }) {
  return me.installation ? (
    <SignUpSetting key={String(me.installation.openSignUps)} isOpen={me.installation.openSignUps} />
  ) : (
    <Unavailable />
  );
}

function SignUpSetting({ isOpen }: { isOpen: boolean }) {
  const client = useQueryClient();
  const change = useMutation({
    mutationFn: () => call(endpoints.editInstallation, {}, { openSignUps: !isOpen }),
    // Also after a failure, since the change may have arrived even if the answer did not.
    onSettled: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
  return (
    <>
      <BackLink to="/workspaces">Your workspaces</BackLink>
      <Heading title="Installation settings" />
      <p className="mt-3 text-muted">
        These apply to every workspace on this server. Only you, its admin, can see them.
      </p>
      <div className="mt-6">
        <ActionRow
          title={isOpen ? "Sign-ups are open" : "Sign-ups are by invitation"}
          text={
            isOpen
              ? "Anyone who can open this address can create an account."
              : "Only people invited to a workspace can create an account."
          }
        >
          {isOpen ? (
            <Button
              variant="link"
              pending={change.isPending}
              onClick={() => {
                change.mutate();
              }}
            >
              Require an invitation
            </Button>
          ) : (
            <Confirm
              trigger="Open sign-ups"
              title="Open sign-ups to everyone?"
              body="Anyone who can open this address can create an account and their own workspaces. Joining an existing workspace still takes an invitation."
              action="Open sign-ups"
              mutation={change}
              onDone={() => undefined}
            />
          )}
          {isOpen && change.error ? <ErrorText>{explain(change.error)}</ErrorText> : null}
        </ActionRow>
      </div>
    </>
  );
}
