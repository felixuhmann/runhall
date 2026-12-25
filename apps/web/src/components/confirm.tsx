import type { UseMutationResult } from "@tanstack/react-query";
import { useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { ErrorText } from "@/components/feedback";
import { explain } from "@/lib/messages";

/**
 * A button that asks before it acts. The native dialog traps focus and returns it on close. Focus
 * starts on Cancel, so a held Enter key cannot confirm.
 */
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
  const id = useId();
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
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        className="m-auto w-11/12 max-w-md rounded-xl border border-border p-6 text-left text-foreground shadow-xl backdrop:bg-foreground/30"
      >
        <h2 id={`${id}-title`} className="text-xl font-semibold wrap-anywhere">
          {title}
        </h2>
        <p id={`${id}-body`} className="mt-3 text-secondary wrap-anywhere">
          {body}
        </p>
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
      </dialog>
    </>
  );
}
