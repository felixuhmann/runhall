import { zodResolver } from "@hookform/resolvers/zod";
import { can, editWorkspaceInput, endpoints } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import type { z } from "zod";
import { PendingButton } from "@/components/buttons";
import { Confirm } from "@/components/confirm";
import { ErrorText } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { Screen } from "@/components/screen";
import { TimeZonePicker } from "@/components/time-zone";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FieldGroup, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { call } from "@/lib/api";
import { explain, formatInstant } from "@/lib/messages";
import { meQuery, useChange, workspaceQuery } from "@/lib/queries";
import { useShell } from "@/routes/shell";

export function GeneralSettings() {
  const { workspace } = useShell();
  return (
    <Screen title="General" workspace={workspace.name}>
      <WorkspaceDetails />
      {workspace.kind === "team" ? <LeaveWorkspace /> : null}
    </Screen>
  );
}

function WorkspaceDetails() {
  const { workspace } = useShell();
  const client = useQueryClient();
  const isEditor = can(workspace, "workspace.edit");
  const edit = useChange(workspace.id, (input: z.infer<typeof editWorkspaceInput>) =>
    call(endpoints.editWorkspace, { workspaceId: workspace.id }, input),
  );
  const { name, timeZone, owner, lastEdit } = workspace;
  const form = useForm({
    resolver: zodResolver(editWorkspaceInput),
    values: { name, timeZone },
    resetOptions: { keepDirtyValues: true },
  });
  const { errors } = form.formState;
  return (
    <form
      noValidate
      onSubmit={(event) =>
        void form.handleSubmit((input) => {
          edit.mutate(input, {
            onSuccess: (saved) => {
              client.setQueryData(workspaceQuery(workspace.id).queryKey, saved);
              form.reset({ name: saved.name, timeZone: saved.timeZone });
              toast.success("Changes saved.");
            },
          });
        })(event)
      }
    >
      <Card>
        <CardHeader>
          <CardTitle>Workspace</CardTitle>
          <CardDescription className="wrap-anywhere">
            Owned by {owner.name}.{" "}
            {lastEdit ? `Last saved ${formatInstant(lastEdit.at)} by ${lastEdit.by}.` : null}
            {isEditor ? null : " Only the owner and admins can change this."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldSet disabled={!isEditor}>
            <FieldGroup>
              <FormField label="Name" error={errors.name?.message}>
                {(control) => <Input {...control} {...form.register("name")} autoComplete="off" />}
              </FormField>
              <FormField
                label="Time zone"
                hint="Runhall uses it for everyone in this workspace."
                error={errors.timeZone?.message}
              >
                {(control) => (
                  <Controller
                    control={form.control}
                    name="timeZone"
                    render={({ field: { value, onChange } }) => (
                      <TimeZonePicker {...control} value={value} onChange={onChange} />
                    )}
                  />
                )}
              </FormField>
            </FieldGroup>
          </FieldSet>
          {edit.error ? <ErrorText>{explain(edit.error)}</ErrorText> : null}
        </CardContent>
        {isEditor ? (
          <CardFooter className="justify-end">
            <PendingButton type="submit" pending={edit.isPending}>
              Save changes
            </PendingButton>
          </CardFooter>
        ) : null}
      </Card>
    </form>
  );
}

function LeaveWorkspace() {
  const { me, workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [isAsking, setIsAsking] = useState(false);
  const isOwner = workspace.role === "owner";
  const leave = useMutation({
    mutationFn: () =>
      call(endpoints.removeMember, { workspaceId: workspace.id, userId: me.user.id }, null),
    // Also after a failure, since the request may have arrived even if the answer did not.
    onSettled: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
    onError: () => client.invalidateQueries({ queryKey: workspaceQuery(workspace.id).queryKey }),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Leave workspace</CardTitle>
        <CardDescription>
          {isOwner
            ? "You own this workspace. Transfer ownership to someone in Teammates before you leave."
            : "You lose access right away, and pending invitations you sent stop working."}
        </CardDescription>
        {isOwner ? null : (
          <CardAction>
            <Button
              variant="destructive"
              onClick={() => {
                setIsAsking(true);
              }}
            >
              Leave workspace
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <Confirm
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        title={`Leave ${workspace.name}?`}
        body="You lose access right away, and what you asked is deleted. You need a new invitation to return."
        action="Leave workspace"
        mutation={leave}
        onDone={() => void navigate("/", { replace: true })}
      />
    </Card>
  );
}
