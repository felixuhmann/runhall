import { endpoints, saveConnectionInput } from "@company/shared";
import type { ModelConnection } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { explainModel } from "@/features/models/model/wording";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";

const textOrNull = (value: string | null) => value?.trim() || null;

/** Adds a connection, or edits the `stored` one. A click beside it does not lose what was typed. */
export function ConnectionDialog({
  connectionId,
  stored,
  onSaved,
  onClose,
}: {
  connectionId: string;
  stored: ModelConnection | undefined;
  onSaved: (connection: ModelConnection) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={onClose} disablePointerDismissal>
      <DialogContent className="max-h-svh overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{stored ? "Edit connection" : "Add connection"}</DialogTitle>
          <DialogDescription>Any endpoint in the OpenAI chat format works.</DialogDescription>
        </DialogHeader>
        <ConnectionForm connectionId={connectionId} stored={stored} onSaved={onSaved} />
      </DialogContent>
    </Dialog>
  );
}

function ConnectionForm({
  connectionId,
  stored,
  onSaved,
}: {
  connectionId: string;
  stored: ModelConnection | undefined;
  onSaved: (connection: ModelConnection) => void;
}) {
  const { workspace } = useShell();
  const save = useChange(workspace.id, (input: z.infer<typeof saveConnectionInput>) =>
    call(endpoints.saveConnection, { workspaceId: workspace.id, connectionId }, input),
  );
  const form = useForm({
    resolver: zodResolver(
      saveConnectionInput.refine(
        ({ address, key }) => !stored?.hasKey || key !== null || address === stored.address,
        { path: ["key"], error: "Enter the key again, because the endpoint changed." },
      ),
    ),
    defaultValues: { name: stored?.name ?? "", address: stored?.address ?? "", key: null },
  });
  const { errors } = form.formState;
  const failure = save.data?.saved === false ? save.data.failure : null;
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) =>
        void form.handleSubmit((input) => {
          save.mutate(input, {
            onSuccess: (result) => {
              if (result.saved) {
                toast.success(`${result.connection.name} is saved.`);
                onSaved(result.connection);
              }
            },
          });
        })(event)
      }
    >
      <FieldGroup>
        <FormField label="Name" error={errors.name?.message}>
          {(control) => <Input {...control} {...form.register("name")} autoComplete="off" />}
        </FormField>
        <FormField
          label="Endpoint"
          hint="Such as https://openrouter.ai/api/v1"
          error={errors.address?.message}
        >
          {(control) => (
            <Input
              {...control}
              {...form.register("address")}
              type="url"
              inputMode="url"
              autoComplete="off"
            />
          )}
        </FormField>
        <FormField
          label="API key"
          hint={
            stored?.hasKey
              ? "Leave empty to keep the stored key."
              : "Leave empty if the endpoint needs none."
          }
          error={errors.key?.message}
        >
          {(control) => (
            <Input
              {...control}
              {...form.register("key", { setValueAs: textOrNull })}
              type="password"
              autoComplete="off"
            />
          )}
        </FormField>
      </FieldGroup>
      {save.error ? <ErrorText>{explain(save.error)}</ErrorText> : null}
      {failure ? (
        <ErrorText>
          {failure.model ? `${failure.model} did not pass its test. ` : null}
          {explainModel(failure)}
        </ErrorText>
      ) : null}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <PendingButton icon={stored ? Check : Plus} type="submit" pending={save.isPending}>
          {stored ? "Save changes" : "Add connection"}
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
