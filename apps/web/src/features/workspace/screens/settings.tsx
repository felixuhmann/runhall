import { can, editWorkspaceInput, endpoints } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, LogOut, Trash2 } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import type { z } from "zod";
import { PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { Screen } from "@/components/common/screen";
import { TimeZonePicker } from "@/components/common/time-zone";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FieldGroup, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { meQuery } from "@/features/account/api/queries";
import { useLeaving } from "@/features/issues/parts/leaving";
import { workspaceQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { sendAndShow } from "@/lib/api/send-and-show";
import { useChange } from "@/lib/api/use-change";
import { formatInstant } from "@/lib/format/time";

export function GeneralSettings() {
  return (
    <Screen title="General">
      <WorkspaceDetails />
      <DangerZone />
    </Screen>
  );
}

function WorkspaceDetails() {
  const { workspace } = useShell();
  const client = useQueryClient();
  const isEditor = can(workspace.role, "workspace.edit");
  const { name, timeZone, issuePrefix, owner, lastEdit } = workspace;
  const form = useForm({
    resolver: zodResolver(editWorkspaceInput),
    values: { name, timeZone, issuePrefix },
    resetOptions: { keepDirtyValues: true },
  });
  const edit = useChange(workspace.id, async (input: z.infer<typeof editWorkspaceInput>) => {
    const query = workspaceQuery(workspace.id);
    const sent = form.getValues();
    const saved = await sendAndShow(client, query, () =>
      call(endpoints.editWorkspace, { workspaceId: workspace.id }, input),
    );
    const { name, timeZone, issuePrefix } = client.getQueryData(query.queryKey) ?? saved;
    const newest = { name, timeZone, issuePrefix };
    const written = form.getValues();
    for (const field of ["name", "timeZone", "issuePrefix"] as const) {
      // Something written while it was being saved stays.
      if (written[field] === sent[field]) {
        form.setValue(field, newest[field]);
      }
    }
    form.reset(newest, { keepDirtyValues: false, keepValues: true });
  });
  const { errors } = form.formState;
  return (
    <form
      noValidate
      onSubmit={(event) =>
        void form.handleSubmit((input) => {
          edit.mutate(input, {
            onSuccess: () => {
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
              <FormField
                label="Issue prefix"
                hint={`Issues are numbered ${issuePrefix}-1, ${issuePrefix}-2 and so on. Links stay the same when you change it.`}
                error={errors.issuePrefix?.message}
              >
                {(control) => (
                  <Controller
                    control={form.control}
                    name="issuePrefix"
                    render={({ field }) => (
                      <Input
                        {...control}
                        {...field}
                        autoComplete="off"
                        onChange={({ target }) => {
                          field.onChange(target.value.toUpperCase());
                        }}
                      />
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
            <PendingButton icon={Check} type="submit" pending={edit.isPending}>
              Save changes
            </PendingButton>
          </CardFooter>
        ) : null}
      </Card>
    </form>
  );
}

/** Both ways out of a workspace. The owner can only delete it, and everyone else can only leave. */
function DangerZone() {
  const { me, workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState<"leave" | "delete" | null>(null);
  const isOwner = can(workspace.role, "workspace.delete");
  const settle = {
    // Also after a failure, since the request may have arrived even if the answer did not.
    onSettled: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
    onError: () => client.invalidateQueries({ queryKey: workspaceQuery(workspace.id).queryKey }),
  };
  const leave = useMutation({
    mutationFn: () =>
      call(endpoints.removeMember, { workspaceId: workspace.id, userId: me.user.id }, null),
    ...settle,
  });
  const remove = useMutation({
    mutationFn: () => call(endpoints.deleteWorkspace, { workspaceId: workspace.id }, null),
    ...settle,
  });
  const { sentence, ...count } = useLeaving("You are", me.user.id, open === "leave");
  const close = () => {
    setOpen(null);
  };
  const done = () => void navigate("/", { replace: true });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Danger zone</CardTitle>
      </CardHeader>
      <CardContent>
        <ItemGroup>
          <Item variant="outline">
            <ItemContent>
              <ItemTitle>Leave workspace</ItemTitle>
              <ItemDescription>
                {isOwner
                  ? "You own this workspace. Transfer ownership to someone in Teammates first."
                  : "You lose access right away, and pending invitations you sent stop working."}
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button
                variant="outline"
                size="sm"
                disabled={isOwner}
                onClick={() => {
                  setOpen("leave");
                }}
              >
                <LogOut aria-hidden data-icon="inline-start" />
                Leave workspace
              </Button>
            </ItemActions>
          </Item>
          {isOwner ? (
            <Item variant="outline">
              <ItemContent>
                <ItemTitle>Delete workspace</ItemTitle>
                <ItemDescription>
                  Deletes its pages, agents, threads and settings for everyone. Nobody can undo it.
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    setOpen("delete");
                  }}
                >
                  <Trash2 aria-hidden data-icon="inline-start" />
                  Delete workspace
                </Button>
              </ItemActions>
            </Item>
          ) : null}
        </ItemGroup>
      </CardContent>
      <Confirm
        isOpen={open === "leave"}
        onOpenChange={close}
        icon={LogOut}
        title={`Leave ${workspace.name}?`}
        body={`You lose access right away. Threads that only you could read are deleted, and shared threads stay. Agents you shared stay with whoever has them. You need a new invitation to return.${sentence}`}
        {...count}
        action="Leave workspace"
        mutation={leave}
        onDone={done}
      />
      <Confirm
        isOpen={open === "delete"}
        onOpenChange={close}
        icon={Trash2}
        title={`Delete ${workspace.name}?`}
        body="Its pages, agents, threads, roles and model connections are deleted for everyone. Nobody can undo this."
        typed={workspace.name}
        action="Delete workspace"
        mutation={remove}
        onDone={() => {
          toast.success(`${workspace.name} was deleted.`);
          done();
        }}
      />
    </Card>
  );
}
