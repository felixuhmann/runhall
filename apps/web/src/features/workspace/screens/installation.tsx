import { endpoints } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LockOpen } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { UnknownScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/messages";
import { meQuery } from "@/lib/queries";

/** Settings for everyone on this server, not for one workspace. */
export function InstallationSettings() {
  const { me, workspace } = useShell();
  return me.installation ? (
    <Screen title="Installation" workspace={workspace.name}>
      <Card>
        <CardHeader>
          <CardTitle>Accounts</CardTitle>
          <CardDescription>
            Applies to every workspace on this server. Only you, its admin, can see this.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SignUpSetting isOpen={me.installation.openSignUps} />
        </CardContent>
      </Card>
    </Screen>
  ) : (
    <UnknownScreen />
  );
}

function SignUpSetting({ isOpen }: { isOpen: boolean }) {
  const client = useQueryClient();
  const [isAsking, setIsAsking] = useState(false);
  const change = useMutation({
    mutationFn: () => call(endpoints.editInstallation, {}, { openSignUps: !isOpen }),
    // Also after a failure, since the change may have arrived even if the answer did not.
    onSettled: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
  });
  return (
    <>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="open-sign-ups">Open sign-ups</FieldLabel>
          <FieldDescription>
            {isOpen
              ? "Anyone who can open this address can create an account."
              : "Only people invited to a workspace can create an account."}
          </FieldDescription>
        </FieldContent>
        <Switch
          id="open-sign-ups"
          checked={isOpen}
          disabled={change.isPending}
          onCheckedChange={(next) => {
            if (next) {
              setIsAsking(true);
              return;
            }
            change.mutate(undefined, {
              onSuccess: () => toast.success("Sign-ups need an invitation now."),
              onError: (error) => toast.error(explain(error)),
            });
          }}
        />
      </Field>
      <Confirm
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        icon={LockOpen}
        title="Open sign-ups to everyone?"
        body="Anyone who can open this address can create an account and their own workspaces. Joining an existing workspace still takes an invitation."
        action="Open sign-ups"
        mutation={change}
        onDone={() => toast.success("Sign-ups are open to everyone.")}
      />
    </>
  );
}
