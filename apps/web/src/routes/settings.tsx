import { zodResolver } from "@hookform/resolvers/zod";
import { can, editWorkspaceInput, endpoints } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import type { z } from "zod";
import { ErrorText } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { TimeZoneSelect } from "@/components/time-zone";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { call } from "@/lib/api";
import { explain, formatInstant } from "@/lib/messages";
import { useChange, workspaceQuery } from "@/lib/queries";
import { useShell } from "@/routes/shell";

export function Settings() {
  const { me, workspace } = useShell();
  const [isEditing, setIsEditing] = useState(false);
  if (isEditing) {
    return (
      <EditWorkspace
        onClose={() => {
          setIsEditing(false);
        }}
      />
    );
  }
  const details = [
    ["Display name", workspace.name],
    ["Time zone", workspace.timeZone],
    ["Owner", workspace.owner.name],
    [
      "Last saved",
      workspace.lastEdit
        ? `${formatInstant(workspace.lastEdit.at)} by ${workspace.lastEdit.by}`
        : "No changes yet",
    ],
  ] as const;
  return (
    <>
      <Heading title="Settings" workspace={workspace.name} />
      <p className="mt-3 text-muted">Workspace details and regional preferences.</p>
      <dl className="mt-10 border-t border-border">
        {details.map(([term, value]) => (
          <div
            key={term}
            className="grid gap-x-4 gap-y-1 border-b border-border py-6 md:grid-cols-10 md:py-8"
          >
            <dt className="md:col-span-3">{term}</dt>
            <dd className="text-muted wrap-anywhere md:col-span-7">{value}</dd>
          </div>
        ))}
      </dl>
      {can(workspace, "workspace.edit") ? (
        <div className="mt-10">
          <Button
            onClick={() => {
              setIsEditing(true);
            }}
          >
            Edit workspace
          </Button>
        </div>
      ) : null}
      <div className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6">
        <p className="text-muted">Need a separate workspace?</p>
        <Link to="/workspaces/new" className={buttonVariants({ variant: "outline" })}>
          New workspace
        </Link>
      </div>
      {can(workspace, "models.manage") ? (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6">
          <p className="text-muted">Models that answer questions in this workspace.</p>
          <Link
            to={`/w/${workspace.id}/settings/models`}
            className={buttonVariants({ variant: "outline" })}
          >
            Models
          </Link>
        </div>
      ) : null}
      {me.installation ? (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6">
          <p className="text-muted">You are the admin of this installation.</p>
          <Link to="/installation" className={buttonVariants({ variant: "outline" })}>
            Installation settings
          </Link>
        </div>
      ) : null}
    </>
  );
}

function EditWorkspace({ onClose }: { onClose: () => void }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const edit = useChange(workspace.id, (input: z.infer<typeof editWorkspaceInput>) =>
    call(endpoints.editWorkspace, { workspaceId: workspace.id }, input),
  );
  const form = useForm({
    resolver: zodResolver(editWorkspaceInput),
    defaultValues: { name: workspace.name, timeZone: workspace.timeZone },
  });
  const { errors } = form.formState;
  return (
    <>
      <Heading title="Edit workspace" workspace={workspace.name} />
      <p className="mt-3 text-muted">Changes apply to this workspace only.</p>
      <form
        noValidate
        className="mt-10 border-t border-border pt-8"
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            edit.mutate(input, {
              onSuccess: (saved) => {
                client.setQueryData(workspaceQuery(workspace.id).queryKey, saved);
                onClose();
              },
            });
          })(event)
        }
      >
        <div className="grid gap-8">
          <Field label="Display name" error={errors.name?.message} beside>
            {(control) => <Input {...control} {...form.register("name")} autoComplete="off" />}
          </Field>
          <Field label="Time zone" error={errors.timeZone?.message} beside>
            {(control) => (
              <TimeZoneSelect
                {...control}
                {...form.register("timeZone")}
                current={workspace.timeZone}
              />
            )}
          </Field>
        </div>
        {edit.error ? <ErrorText>{explain(edit.error)}</ErrorText> : null}
        <div className="mt-10 flex flex-wrap gap-3">
          <Button type="submit" pending={edit.isPending}>
            Save changes
          </Button>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </>
  );
}
