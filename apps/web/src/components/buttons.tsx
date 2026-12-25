import { cn } from "cn";
import type { ComponentProps } from "react";
import { Link } from "react-router";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** While `pending` it ignores clicks but keeps keyboard focus. */
export function PendingButton({
  pending,
  children,
  ...props
}: ComponentProps<typeof Button> & { pending: boolean }) {
  return (
    <Button {...props} disabled={pending} focusableWhenDisabled>
      {pending ? <Spinner aria-hidden data-icon="inline-start" /> : null}
      {children}
    </Button>
  );
}

/** A link that looks like a button. */
export function LinkButton({
  variant,
  size,
  ...props
}: Omit<ComponentProps<typeof Link>, "className"> &
  Pick<ComponentProps<typeof Button>, "variant" | "size">) {
  return <Link {...props} className={cn(buttonVariants({ variant, size }))} />;
}
