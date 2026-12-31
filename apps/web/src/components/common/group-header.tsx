import { cn } from "cn";
import type { ReactNode } from "react";

/** What a group of a list or a column of a board is called, and how much it holds. */
export const GroupHeader = ({
  isBoard,
  icon,
  name,
  look,
  count,
  children,
}: {
  isBoard: boolean;
  icon: ReactNode;
  name: string;
  /** Another color of the name. */
  look?: string;
  count: number;
  /** What can be done with the group. */
  children?: ReactNode;
}) => (
  <div
    className={cn(
      "flex items-center pr-2 text-sm",
      isBoard ? "h-11 shrink-0 gap-2 pl-3" : "h-10 gap-3 bg-muted/60 pl-4",
    )}
  >
    {icon}
    <h2 title={name} className={cn("min-w-0 truncate font-medium", look)}>
      {name}
    </h2>
    <span className="text-muted-foreground tabular-nums">{count}</span>
    {children}
  </div>
);
