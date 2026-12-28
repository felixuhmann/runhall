import { Check } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { z } from "zod";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { CancelButton, FormDialog } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { LeaveGuard } from "@/components/leave-guard";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useFormDraft } from "@/hooks/use-form-draft";
import type { Answer, ProjectEdit } from "@/hooks/use-project-edit";

/**
 * Asks for one line. It stays open with what someone wrote until that is saved. After somebody else
 * was faster it shows what stands there now, and only that can be replaced by the next try.
 */
export function TextDialog<Value>({
  title,
  description,
  label,
  start,
  icon = Check,
  action = "Save",
  read,
  edit: { isPending, refusal, forget },
  save,
  onSaved,
  onClose,
}: {
  title: string;
  description: string;
  label: string;
  start: string;
  icon?: LucideIcon;
  action?: string;
  read: (text: string) => z.ZodSafeParseResult<Value>;
  edit: Pick<ProjectEdit, "isPending" | "refusal" | "forget">;
  /** Replaces what the person has seen, which is `seen`. */
  save: (value: Value, seen: string) => Promise<Answer<string>>;
  /** Runs once it is closed. */
  onSaved?: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(start);
  const [seen, setSeen] = useState(start);
  const [isReplaced, setIsReplaced] = useState(false);
  const [problem, setProblem] = useState<string>();
  const draft = useFormDraft(text !== seen, text, isPending);
  const close = () => {
    forget();
    onClose();
  };
  const submit = async () => {
    const { data, error } = read(text);
    setProblem(error?.issues[0]?.message);
    if (error) {
      return;
    }
    const answer = await save(data, seen);
    if (answer.isSaved) {
      draft.set(false);
      close();
      onSaved?.();
    } else if (answer.now !== null) {
      setSeen(answer.now);
      setIsReplaced(true);
    }
  };
  return (
    <FormDialog onClose={close}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="wrap-anywhere">{description}</DialogDescription>
      </DialogHeader>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isPending) {
            void submit();
          }
        }}
      >
        <LeaveGuard draft={draft} />
        <FormField label={label} error={problem}>
          {(control) => (
            <Input
              {...control}
              value={text}
              readOnly={isPending}
              autoComplete="off"
              onChange={({ target }) => {
                setText(target.value);
              }}
            />
          )}
        </FormField>
        {refusal ? (
          <ErrorText>
            {refusal}
            {isReplaced ? ` ${seen ? `It is now “${seen}”.` : "It is empty now."}` : null}
          </ErrorText>
        ) : null}
        <DialogFooter>
          <CancelButton isSaving={isPending} />
          <PendingButton icon={icon} type="submit" pending={isPending}>
            {action}
          </PendingButton>
        </DialogFooter>
      </form>
    </FormDialog>
  );
}
