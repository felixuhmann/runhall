import { changeSalesSettingsInput, fieldType, fieldTypeName } from "@company/shared";
import type { FieldType, SalesKind } from "@company/shared";
import { Plus } from "lucide-react";
import { useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useChangeSettings } from "@/features/sales-fields/api/mutations";
import { describeRefusal } from "@/features/sales-fields/hooks/use-sales-settings";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";

const types = fieldType.options.map((value) => ({ value, label: fieldTypeName[value] }));

export function NewFieldDialog({ kind, onClose }: { kind: SalesKind; onClose: () => void }) {
  const { workspace } = useShell();
  const { mutate, isPending, error: failure } = useChangeSettings(workspace.id);
  // The same for every try, so that sending again after a lost answer makes one.
  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState("");
  const [type, setType] = useState<FieldType>("text");
  const [choices, setChoices] = useState("");
  const [problem, setProblem] = useState<{ name?: string; choices?: string }>({});
  const written = [name, choices].join("\n\n").trim();
  const draft = useFormDraft(written !== "", written, isPending);
  const submit = () => {
    const names =
      type === "choice"
        ? choices
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
        : [];
    const { data, error } = changeSalesSettingsInput.safeParse({
      change: "addField",
      id,
      kind,
      name,
      type,
      choices: names.map((choice) => ({ id: crypto.randomUUID(), name: choice })),
    });
    if (error) {
      const [issue] = error.issues;
      setProblem({ [issue?.path[0] === "choices" ? "choices" : "name"]: issue?.message });
      return;
    }
    if (type === "choice" && names.length === 0) {
      setProblem({ choices: "Enter at least one choice." });
      return;
    }
    setProblem({});
    mutate(data, {
      onSuccess: () => {
        draft.set(false);
        onClose();
      },
    });
  };
  return (
    <FormDialog onClose={onClose}>
      <DialogHeader>
        <DialogTitle>New field</DialogTitle>
        <DialogDescription>Every {kind} gets it. Nobody has to fill it in.</DialogDescription>
      </DialogHeader>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isPending) {
            submit();
          }
        }}
      >
        <LeaveGuard draft={draft} />
        <FormField label="Name" error={problem.name}>
          {(control) => (
            <Input
              {...control}
              value={name}
              readOnly={isPending}
              autoComplete="off"
              onChange={({ target }) => {
                setName(target.value);
              }}
            />
          )}
        </FormField>
        <FormField label="Type" hint="It stays. Everything else can change later.">
          {(control) => (
            <Select
              items={types}
              value={type}
              disabled={isPending}
              onValueChange={(next) => {
                setType(fieldType.catch(type).parse(next));
              }}
            >
              <SelectTrigger {...control} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {types.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </FormField>
        {type === "choice" ? (
          <FormField label="Choices" hint="One on each line." error={problem.choices}>
            {(control) => (
              <Textarea
                {...control}
                value={choices}
                readOnly={isPending}
                className="max-h-64 min-h-24"
                onChange={({ target }) => {
                  setChoices(target.value);
                }}
              />
            )}
          </FormField>
        ) : null}
        {failure ? <ErrorText>{describeRefusal(failure)}</ErrorText> : null}
        <DialogFooter>
          <CancelButton isSaving={isPending} />
          <PendingButton icon={Plus} type="submit" pending={isPending}>
            Create field
          </PendingButton>
        </DialogFooter>
      </form>
    </FormDialog>
  );
}
