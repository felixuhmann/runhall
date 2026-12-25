import { ChevronDown } from "lucide-react";
import { useId } from "react";
import type { ComponentProps, ReactNode } from "react";

interface Control {
  id: string;
  "aria-invalid": boolean;
  "aria-describedby": string | undefined;
}

export function Field({
  label,
  hint,
  error,
  beside = false,
  children,
}: {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  /** Puts the label to the left of the control when there is room. */
  beside?: boolean;
  children: (control: Control) => ReactNode;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={beside ? "grid gap-2 md:grid-cols-10 md:gap-4" : "grid gap-3"}>
      <label
        htmlFor={id}
        className={beside ? "font-semibold md:col-span-3 md:pt-3" : "font-semibold"}
      >
        {label}
      </label>
      <div className={beside ? "grid gap-2 md:col-span-7" : "grid gap-2"}>
        {children({
          id,
          "aria-invalid": error !== undefined,
          "aria-describedby": note ? `${id}-note` : undefined,
        })}
        {note ? (
          <p id={`${id}-note`} className={error ? "text-sm text-danger" : "text-sm text-muted"}>
            {note}
          </p>
        ) : null}
      </div>
    </div>
  );
}

const box = "w-full rounded-lg border border-border bg-background px-4 aria-invalid:border-danger";
const control = `h-13 ${box}`;

export function Input(props: Omit<ComponentProps<"input">, "className">) {
  return <input {...props} className={`${control} read-only:bg-panel read-only:text-muted`} />;
}

/** `isCode` is for text whose columns matter, such as Markdown. */
export function TextArea({
  isCode = false,
  ...props
}: Omit<ComponentProps<"textarea">, "className"> & { isCode?: boolean }) {
  const font = isCode ? "font-mono text-sm leading-6" : "leading-7";
  return <textarea {...props} className={`block py-3 ${font} ${box}`} />;
}

export function Select(props: Omit<ComponentProps<"select">, "className">) {
  return (
    <span className="relative block">
      <select {...props} className={`${control} cursor-pointer appearance-none pr-10`} />
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-muted"
      />
    </span>
  );
}
