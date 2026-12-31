import { can } from "@company/shared";
import { Check } from "lucide-react";
import { Controller } from "react-hook-form";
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
import { useDetailsForm } from "@/features/workspace/hooks/use-details-form";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { formatInstant } from "@/lib/format/time";

/** The settings of a workspace. Everyone reads them, and the owner and admins change them. */
export function WorkspaceDetails() {
  const { workspace } = useShell();
  const isEditor = can(workspace.role, "workspace.edit");
  const { issuePrefix, owner, lastEdit } = workspace;
  const { form, edit, save } = useDetailsForm(workspace);
  const { errors } = form.formState;
  return (
    <form noValidate onSubmit={save}>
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
