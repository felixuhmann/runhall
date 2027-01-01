import { createWorkspaceInput } from "@company/shared";
import type { Me } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import type { z } from "zod";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { TimeZonePicker, localTimeZone } from "@/components/common/time-zone";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useCreateWorkspace } from "@/features/account/api/mutations";
import { AccountCard } from "@/features/account/parts/account-frame";
import { useRetryId } from "@/hooks/use-retry-id";
import { explain } from "@/lib/api/explain";

export function NewWorkspace({ me }: { me: Me }) {
  const { id: workspaceId, renewIfTaken } = useRetryId();
  const navigate = useNavigate();
  const create = useCreateWorkspace(workspaceId);
  const form = useForm<z.infer<typeof createWorkspaceInput>>({
    resolver: zodResolver(createWorkspaceInput),
    defaultValues: { name: "", timeZone: localTimeZone },
  });
  const { errors } = form.formState;
  return (
    <AccountCard
      title="Create workspace"
      description="You will be the owner."
      footer={me.workspaces.length === 0 ? null : <Link to="/workspaces">Your workspaces</Link>}
    >
      <form
        noValidate
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            create.mutate(input, {
              onSuccess: ({ id }) => void navigate(`/w/${id}/welcome`, { replace: true }),
              onError: renewIfTaken,
            });
          })(event)
        }
      >
        <FieldGroup>
          <FormField label="Name" error={errors.name?.message}>
            {(control) => <Input {...control} {...form.register("name")} autoComplete="off" />}
          </FormField>
          <FormField label="Time zone" error={errors.timeZone?.message}>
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
          {create.error ? <ErrorText>{explain(create.error)}</ErrorText> : null}
          <PendingButton icon={Plus} type="submit" pending={create.isPending}>
            Create workspace
          </PendingButton>
        </FieldGroup>
      </form>
    </AccountCard>
  );
}
