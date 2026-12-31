import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { TextLink } from "@/components/common/text-link";
import { TableCell } from "@/components/ui/table";

/** The cell that names a row and opens it. What finds no column stands below as its children. */
export const NameCell = ({
  to,
  icon: Icon,
  name,
  second,
  note,
  isBusy = false,
  children,
}: {
  to: string;
  icon?: LucideIcon;
  name: string;
  /** A second line of the name. */
  second?: string;
  /** A line in small letters below. */
  note?: string | null;
  isBusy?: boolean;
  children?: ReactNode;
}) => (
  <TableCell className="w-full max-w-0">
    <TextLink
      to={to}
      title={second === undefined ? name : `${name}: ${second}`}
      className={cn(
        "flex min-w-0 items-center gap-3",
        second === undefined && "py-1",
        isBusy && "opacity-50",
      )}
    >
      {Icon ? <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" /> : null}
      {second === undefined ? (
        <span className="truncate font-medium">{name}</span>
      ) : (
        <span className="grid min-w-0">
          <span className="truncate font-medium">{name}</span>
          <span className="truncate text-xs text-muted-foreground">{second}</span>
        </span>
      )}
    </TextLink>
    {note ? (
      <p title={note} className="truncate pl-7 text-xs text-muted-foreground">
        {note}
      </p>
    ) : null}
    {children}
  </TableCell>
);
