import { Check } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { z } from "zod";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { LeaveGuard } from "@/components/leave-guard";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useFormDraft } from "@/hooks/use-form-draft";
import type { Answer, ProjectEdit } from "@/hooks/use-project-edit";
import { askToClose } from "@/lib/leaving";

/**
 * Asks for one line. It stays open with what someone wrote until that is saved. After somebody else
 * was faster it shows what stands there now, and only that can be replaced by the next try. It does
 * not close while it saves, so that the answer cannot close another dialog.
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
  const draft = useFormDraft(text !== seen, text);
  const close = () => {
    forget();
    onClose();
  };
  const ask = () => {
    if (!isPending) {
      askToClose(close);
    }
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
    <Dialog open onOpenChange={ask}>
      <DialogContent className="max-h-svh overflow-y-auto" showCloseButton={!isPending}>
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
            <Button type="button" variant="outline" disabled={isPending} onClick={ask}>
              Cancel
            </Button>
            <PendingButton icon={icon} type="submit" pending={isPending}>
              {action}
            </PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
