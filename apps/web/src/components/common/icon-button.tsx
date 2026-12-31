import type { LucideIcon } from "lucide-react";
import { Pencil, Plus } from "lucide-react";
import type { ComponentProps } from "react";
import { LinkButton } from "@/components/common/buttons";
import { Hint } from "@/components/common/hint";
import { Button } from "@/components/ui/button";

interface Named {
  /** What it does. A screen reader says it, and a tooltip shows it. */
  label: string;
  /** The keys that do the same, such as `Mod-Shift-k`. */
  shortcut?: string;
}

/** A button that only shows an icon. */
export const IconButton = ({
  label,
  shortcut,
  size = "icon-sm",
  variant = "ghost",
  isWide = false,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "aria-label" | "title"> &
  Named & {
    /** While it shows its label beside the icon. It stays the same button, so it keeps the focus. */
    isWide?: boolean;
  }) => (
  <Hint label={label} shortcut={shortcut} isOff={isWide}>
    <Button
      {...props}
      variant={variant}
      size={isWide ? "sm" : size}
      aria-label={isWide ? undefined : label}
    >
      {children}
      {isWide ? label : null}
    </Button>
  </Hint>
);

/** A link that only shows an icon. Without an address it is a button that is off. */
export const IconLink = ({
  label,
  shortcut,
  icon: Icon,
  to,
}: Named & { icon: LucideIcon; to: string | undefined }) =>
  to === undefined ? (
    <IconButton label={label} disabled>
      <Icon aria-hidden />
    </IconButton>
  ) : (
    <Hint label={label} shortcut={shortcut}>
      <LinkButton icon={Icon} variant="ghost" size="icon-sm" to={to} aria-label={label} />
    </Hint>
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
  <IconButton
    label={`${isEmpty ? "Add" : "Edit"} ${name}`}
    isWide={isEmpty}
    className={isEmpty ? "-ml-2.5" : ""}
    onClick={onClick}
  >
    {isEmpty ? <Plus aria-hidden data-icon="inline-start" /> : <Pencil aria-hidden />}
  </IconButton>
);
