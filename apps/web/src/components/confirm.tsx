import type { UseMutationResult } from "@tanstack/react-query";
import { useRef } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ErrorText } from "@/components/feedback";
import { explain } from "@/lib/messages";

/** A button that asks before it acts. Focus starts on Cancel, so a held Enter key cannot confirm. */
export function Confirm({
  trigger,
  title,
  body,
  action,
  mutation,
  onDone,
}: {
  trigger: string;
  title: string;
  body: string;
  action: string;
  mutation: Pick<
    UseMutationResult<unknown, Error, void>,
    "mutate" | "reset" | "isPending" | "error"
  >;
  onDone: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const close = () => dialog.current?.close();
  return (
    <>
      <Button
        variant="link"
        aria-haspopup="dialog"
        onClick={() => {
          mutation.reset();
          dialog.current?.showModal();
          cancel.current?.focus();
        }}
      >
        {trigger}
      </Button>
      <Dialog ref={dialog} title={title} body={body}>
        {mutation.error ? <ErrorText>{explain(mutation.error)}</ErrorText> : null}
        <div className="mt-6 flex flex-wrap gap-3">
          <Button
            variant="danger"
            pending={mutation.isPending}
            onClick={() => {
              mutation.mutate(undefined, {
                onSuccess: () => {
                  close();
                  onDone();
                },
              });
            }}
          >
            {action}
          </Button>
          <Button ref={cancel} variant="outline" onClick={close}>
            Cancel
          </Button>
        </div>
      </Dialog>
    </>
  );
}
