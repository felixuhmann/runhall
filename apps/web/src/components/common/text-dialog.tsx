import { Check } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { ComponentProps } from "react";
import type { z } from "zod";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Answer, EditState } from "@/hooks/use-edit";
import { useFormDraft } from "@/hooks/use-form-draft";

function whatStandsThere(text: string, isLong: boolean) {
  if (isLong) {
    return "Save again to replace the new text, or cancel to read it.";
  }
  return text ? `It is now “${text}”.` : "It is empty now.";
}

/** Where someone writes it, in one line or in several. */
function Writing({
  isLong,
  onText,
  ...box
}: Pick<
  ComponentProps<"input">,
  "id" | "aria-invalid" | "aria-describedby" | "value" | "readOnly"
> & { isLong: boolean; onText: (text: string) => void }) {
  const onChange = ({ target }: { target: { value: string } }) => {
    onText(target.value);
  };
  return isLong ? (
    <Textarea {...box} className="max-h-96 min-h-48" onChange={onChange} />
  ) : (
    <Input {...box} autoComplete="off" onChange={onChange} />
  );
}

/**
 * Asks for a text, which is one line unless `isLong`. It stays open with what someone wrote until
 * that is saved. After somebody else was faster it shows what stands there now, and only that can be
 * replaced by the next try.
 */
export function TextDialog<Value>({
  title,
  description,
  label,
  start,
  isLong = false,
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
  isLong?: boolean;
  icon?: LucideIcon;
  action?: string;
  read: (text: string) => z.ZodSafeParseResult<Value>;
  edit: EditState;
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
    <FormDialog onClose={close} className={isLong ? "sm:max-w-2xl" : ""}>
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
            <Writing
              {...control}
              isLong={isLong}
              value={text}
              readOnly={isPending}
              onText={setText}
            />
          )}
        </FormField>
        {refusal ? (
          <ErrorText>
            {refusal}
            {isReplaced ? ` ${whatStandsThere(seen, isLong)}` : null}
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
