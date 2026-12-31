import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import { Pencil, Plus } from "lucide-react";
import { useRef } from "react";
import type { ComponentProps } from "react";
import { Link } from "react-router";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

interface Labelled {
  /** Every button that does something important shows one beside its words. */
  icon: LucideIcon;
}

/**
 * While `pending` it ignores clicks but keeps keyboard focus. A change says one timeout after its
 * click that it is on its way, so until then a second click counts as the same one.
 */
export function PendingButton({
  icon: Icon,
  pending,
  disabled = false,
  onClick,
  children,
  ...props
}: ComponentProps<typeof Button> & Labelled & { pending: boolean }) {
  const isStarting = useRef(false);
  return (
    <Button
      {...props}
      disabled={pending || disabled}
      focusableWhenDisabled={pending}
      onClick={(event) => {
        if (isStarting.current) {
          // Neither what it does nor the form it sends.
          event.preventDefault();
          return;
        }
        isStarting.current = true;
        // The timeout of the change comes after the first of these two and before the second.
        setTimeout(() => {
          setTimeout(() => {
            isStarting.current = false;
          });
        });
        onClick?.(event);
      }}
    >
      {pending ? (
        <Spinner aria-hidden data-icon="inline-start" />
      ) : (
        <Icon aria-hidden data-icon="inline-start" />
      )}
      {children}
    </Button>
  );
}

/** A quiet one, whose icon stands in line with the text above it. */
export const QuietButton = ({
  icon = Plus,
  pending = false,
  ...props
}: Omit<
  ComponentProps<typeof PendingButton>,
  "icon" | "pending" | "variant" | "size" | "className"
> &
  Partial<Labelled> & { pending?: boolean }) => (
  <PendingButton
    {...props}
    icon={icon}
    pending={pending}
    variant="ghost"
    size="sm"
    className="-ml-2.5"
  />
);

/** Adds a text, or edits the one that is there. It is one button, so that the focus finds it again. */
export const EditTextButton = ({
  name,
  isEmpty,
  onClick,
}: {
  /** What the text is, such as summary. */
  name: string;
  isEmpty: boolean;
  onClick: () => void;
}) => (
  <Button
    variant="ghost"
    size={isEmpty ? "sm" : "icon-sm"}
    className={isEmpty ? "-ml-2.5" : ""}
    aria-label={isEmpty ? undefined : `Edit ${name}`}
    title={isEmpty ? undefined : `Edit ${name}`}
    onClick={onClick}
  >
    {isEmpty ? (
      <>
        <Plus aria-hidden data-icon="inline-start" />
        Add {name}
      </>
    ) : (
      <Pencil aria-hidden />
    )}
  </Button>
);

/** A link that looks like a button. */
export function LinkButton({
  icon: Icon,
  variant,
  size,
  children,
  ...props
}: Omit<ComponentProps<typeof Link>, "className"> &
  Labelled &
  Pick<ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <Link {...props} className={cn(buttonVariants({ variant, size }))}>
      <Icon aria-hidden data-icon="inline-start" />
      {children}
    </Link>
  );
}
