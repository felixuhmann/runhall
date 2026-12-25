import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

export const buttonVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-2 text-nav aria-disabled:cursor-default aria-disabled:opacity-60",
  {
    variants: {
      variant: {
        primary:
          "min-h-10 rounded-lg bg-primary px-4 text-primary-foreground hover:bg-primary-hover",
        outline: "min-h-10 rounded-lg border border-border bg-background px-4 hover:bg-panel",
        danger: "min-h-10 rounded-lg bg-danger px-4 text-primary-foreground hover:opacity-90",
        link: "min-h-8 rounded-sm text-accent underline-offset-4 hover:underline",
        icon: "size-9 rounded-lg text-secondary hover:bg-selected",
      },
    },
    defaultVariants: { variant: "primary" },
  },
);

/** While `pending` the button ignores clicks but keeps keyboard focus. */
export function Button({
  variant,
  pending = false,
  onClick,
  type = "button",
  ...props
}: Omit<ComponentProps<"button">, "className"> &
  VariantProps<typeof buttonVariants> & { pending?: boolean }) {
  return (
    <button
      {...props}
      type={type === "submit" ? "submit" : "button"}
      className={buttonVariants({ variant })}
      aria-disabled={pending}
      onClick={(event) => {
        if (pending) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    />
  );
}
