import { zodResolver } from "@hookform/resolvers/zod";
import { endpoints, MODEL_LIMIT, saveConnectionInput } from "@company/shared";
import type { ModelConnection } from "@company/shared";
import { Plus, Send, X } from "lucide-react";
import { useFieldArray, useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { FieldDescription, FieldGroup, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { call } from "@/lib/api";
import { explain, explainModel } from "@/lib/messages";
import { useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

const newModel = { name: "", contextWindow: null };
const textOrNull = (value: string | null) => value?.trim() || null;
const numberOrNull = (value: string | number | null) =>
  value === null || value === "" ? null : Number(value);

/** Adds a connection, or edits the `stored` one. A click beside it does not lose what was typed. */
export function ConnectionDialog({
  connectionId,
  stored,
  onClose,
}: {
  connectionId: string;
  stored: ModelConnection | undefined;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={onClose} disablePointerDismissal>
      <DialogContent className="max-h-svh overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{stored ? "Edit connection" : "Add connection"}</DialogTitle>
          <DialogDescription>
            Any endpoint in the OpenAI chat format works. Its models must be able to use tools.
          </DialogDescription>
        </DialogHeader>
        <ConnectionForm connectionId={connectionId} stored={stored} onSaved={onClose} />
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
  onSaved: () => void;
}) {
  const { workspace } = useShell();
  const save = useChange(workspace.id, (input: z.infer<typeof saveConnectionInput>) =>
    call(endpoints.saveConnection, { workspaceId: workspace.id, connectionId }, input),
  );
  const form = useForm({
    resolver: zodResolver(
      saveConnectionInput.refine(
        ({ address, key }) => !stored?.hasKey || key !== null || address === stored.address,
        { path: ["key"], error: "Enter the key again, because the address changed." },
      ),
    ),
    defaultValues: {
      name: stored?.name ?? "",
      address: stored?.address ?? "",
      key: null,
      models: stored?.models ?? [newModel],
    },
  });
  const models = useFieldArray({ control: form.control, name: "models" });
  const { errors } = form.formState;
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) =>
        void form.handleSubmit((input) => {
          save.mutate(input, {
            onSuccess: (result) => {
              if (result.saved) {
                toast.success(`${result.connection.name} passed its test and is saved.`);
                onSaved();
                return;
              }
              for (const failure of result.failures) {
                const index = input.models.findIndex(({ name }) => name === failure.model);
                form.setError(`models.${index}.name`, { message: explainModel(failure) });
              }
            },
          });
        })(event)
      }
    >
      <Alert role="note">
        <Send />
        <AlertTitle>This endpoint receives what Ask reads</AlertTitle>
        <AlertDescription>
          Every question goes to it, along with the pages Ask reads for the person asking. That
          includes restricted pages.
        </AlertDescription>
      </Alert>
      <FieldGroup>
        <FormField label="Name" error={errors.name?.message}>
          {(control) => <Input {...control} {...form.register("name")} autoComplete="off" />}
        </FormField>
        <FormField
          label="Address"
          hint="Such as https://api.example.com/v1"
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
          label="Key"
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
        <FieldSet>
          <FieldLegend variant="label">Models</FieldLegend>
          <FieldDescription>
            The name at the endpoint, and the context window in tokens. Leave the context window
            empty to use what the endpoint says.
          </FieldDescription>
          {models.fields.map((field, index) => (
            <div key={field.id} className="flex items-start gap-2">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                <FormField
                  label={`Model ${index + 1}`}
                  error={errors.models?.[index]?.name?.message}
                >
                  {(control) => (
                    <Input
                      {...control}
                      {...form.register(`models.${index}.name`)}
                      autoComplete="off"
                    />
                  )}
                </FormField>
                <FormField
                  label={`Context window ${index + 1}`}
                  error={errors.models?.[index]?.contextWindow?.message}
                >
                  {(control) => (
                    <Input
                      {...control}
                      {...form.register(`models.${index}.contextWindow`, {
                        setValueAs: numberOrNull,
                      })}
                      inputMode="numeric"
                      autoComplete="off"
                    />
                  )}
                </FormField>
              </div>
              {models.fields.length > 1 ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove model ${index + 1}`}
                  onClick={() => {
                    models.remove(index);
                  }}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
            </div>
          ))}
          {errors.models?.root ? <ErrorText>{errors.models.root.message}</ErrorText> : null}
          {models.fields.length < MODEL_LIMIT ? (
            <div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  models.append(newModel);
                }}
              >
                <Plus aria-hidden data-icon="inline-start" />
                Add another model
              </Button>
            </div>
          ) : null}
        </FieldSet>
      </FieldGroup>
      {save.error ? <ErrorText>{explain(save.error)}</ErrorText> : null}
      {save.data?.saved === false ? (
        <ErrorText>
          Nothing was saved, because a model did not pass its test. The reason is next to it.
        </ErrorText>
      ) : null}
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {save.isPending ? "Testing each model. This can take a minute." : null}
      </p>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <PendingButton type="submit" pending={save.isPending}>
          Test and save
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
