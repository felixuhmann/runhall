import type { UseMutationResult } from "@tanstack/react-query";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { explain } from "@/lib/messages";

export interface Question {
  title: string;
  body: string;
  /** What the button that goes ahead says. */
  action: string;
  mutation: Pick<
    UseMutationResult<unknown, Error, void>,
    "mutate" | "reset" | "isPending" | "error"
  >;
  onDone: () => void;
}

/** Asks before something that is hard to undo. Focus starts on Cancel, so a held Enter key is safe. */
export function Confirm({
  isOpen,
  onOpenChange,
  title,
  body,
  action,
  mutation,
  onDone,
}: Question & { isOpen: boolean; onOpenChange: (isOpen: boolean) => void }) {
  return (
    <AlertDialog
      open={isOpen}
      onOpenChange={(next) => {
        mutation.reset();
        onOpenChange(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        {mutation.error ? <ErrorText>{explain(mutation.error)}</ErrorText> : null}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <PendingButton
            variant="destructive"
            pending={mutation.isPending}
            onClick={() => {
              mutation.mutate(undefined, {
                onSuccess: () => {
                  onOpenChange(false);
                  onDone();
                },
              });
            }}
          >
            {action}
          </PendingButton>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
