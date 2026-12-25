import { useId } from "react";
import type { ReactNode, RefObject } from "react";

/** The native dialog traps focus and returns it on close. Open it with `showModal`. */
export function Dialog({
  ref,
  title,
  body,
  onClose,
  children,
}: {
  ref: RefObject<HTMLDialogElement | null>;
  title: string;
  body: string;
  onClose?: () => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      className="m-auto w-11/12 max-w-md rounded-xl border border-border p-6 text-left text-foreground shadow-xl backdrop:bg-foreground/30"
      onClose={onClose}
    >
      <h2 id={`${id}-title`} className="text-xl font-semibold wrap-anywhere">
        {title}
      </h2>
      <p id={`${id}-body`} className="mt-3 text-secondary wrap-anywhere">
        {body}
      </p>
      {children}
    </dialog>
  );
}
