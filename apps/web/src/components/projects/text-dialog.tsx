import { Check } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { z } from "zod";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { FormField } from "@/components/form-field";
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
import { Input } from "@/components/ui/input";
import type { ProjectEdit } from "@/hooks/use-project-edit";

/** Asks for one line. It stays open with what someone wrote until that is saved. */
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
  onClose,
}: {
  title: string;
  description: string;
  label: string;
  start: string;
  icon?: LucideIcon;
  action?: string;
  read: (text: string) => z.ZodSafeParseResult<Value>;
  edit: ProjectEdit;
  /** Resolves to whether it is saved. */
  save: (value: Value) => Promise<boolean>;
  onClose: () => void;
}) {
  const [text, setText] = useState(start);
  const [problem, setProblem] = useState<string>();
  const close = () => {
    forget();
    onClose();
  };
  const submit = async () => {
    const { data, error } = read(text);
    setProblem(error?.issues[0]?.message);
    if (!error && (await save(data))) {
      close();
    }
  };
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent>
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
          {refusal ? <ErrorText>{refusal}</ErrorText> : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
            <PendingButton icon={icon} type="submit" pending={isPending}>
              {action}
            </PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
