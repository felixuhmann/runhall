import type { UseMutationResult } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { TextField } from "@/components/common/text-field";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { explain } from "@/lib/api/explain";

export interface Question {
  icon: LucideIcon;
  title: string;
  body: string;
  /** More than a sentence of what it does. It scrolls when it is long. */
  details?: ReactNode;
  /** Something it has to say is not known yet. */
  isIncomplete?: boolean;
  /** What the button that goes ahead says. */
  action: string;
  mutation: Pick<
    UseMutationResult<unknown, Error, void>,
    "mutateAsync" | "reset" | "isPending" | "error"
  >;
  onDone: () => void;
  /** What someone has to type first, for something nobody can undo. */
  typed?: string;
}

/**
 * Asks before something that is hard to undo. Focus starts before Cancel or on it, so a held Enter key
 * is safe. Once someone went ahead it stays open, because nobody can take that back, and a refusal
 * shows here.
 */
export function Confirm({
  icon,
  isOpen,
  onOpenChange,
  title,
  body,
  details,
  isIncomplete = false,
  action,
  mutation,
  onDone,
  typed,
}: Question & { isOpen: boolean; onOpenChange: (isOpen: boolean) => void }) {
  const [text, setText] = useState("");
  return (
    <AlertDialog
      open={isOpen}
      onOpenChange={(next) => {
        if (mutation.isPending) {
          return;
        }
        mutation.reset();
        setText("");
        onOpenChange(next);
      }}
    >
      <AlertDialogContent className="wrap-anywhere">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        {details ? (
          <div
            role="group"
            aria-label="What changes"
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the keyboard can scroll it too
            tabIndex={0}
            className="max-h-64 overflow-y-auto rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {details}
          </div>
        ) : null}
        {typed === undefined ? null : (
          <TextField label={`Type ${typed} to go ahead`} value={text} onText={setText} />
        )}
        {mutation.error ? <ErrorText>{explain(mutation.error)}</ErrorText> : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={mutation.isPending}>Cancel</AlertDialogCancel>
          <PendingButton
            icon={icon}
            variant="destructive"
            pending={mutation.isPending}
            disabled={isIncomplete || (typed !== undefined && text.trim() !== typed)}
            onClick={() => {
              // Reloading after a deletion can unmount this dialog before the mutation settles.
              void mutation.mutateAsync().then(
                () => {
                  onOpenChange(false);
                  onDone();
                },
                () => undefined,
              );
            }}
          >
            {action}
          </PendingButton>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
