import { can, editWorkspaceInput } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { TimeZonePicker } from "@/components/common/time-zone";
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
import { useEditWorkspace } from "@/features/workspace/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { formatInstant } from "@/lib/format/time";

export function WorkspaceDetails() {
  const { workspace } = useShell();
  const isEditor = can(workspace.role, "workspace.edit");
  const { name, timeZone, issuePrefix, owner, lastEdit } = workspace;
  const form = useForm({
    resolver: zodResolver(editWorkspaceInput),
    values: { name, timeZone, issuePrefix },
    resetOptions: { keepDirtyValues: true },
  });
  const edit = useEditWorkspace(workspace.id, ({ name, timeZone, issuePrefix }, sent) => {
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
          edit.mutate(
            { input, sent: form.getValues() },
            {
              onSuccess: () => {
                toast.success("Changes saved.");
              },
            },
          );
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
