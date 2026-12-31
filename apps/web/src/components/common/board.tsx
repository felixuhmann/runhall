import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";

/** Columns side by side. A phone shows one at a time. */
export const Board = ({ children }: { children: ReactNode }) => (
  <div
    data-board
    className="flex h-full gap-3 overflow-x-auto px-4 pb-4 max-sm:snap-x max-sm:snap-mandatory"
  >
    {children}
  </div>
);

/** A column that scrolls by itself below its header. */
export const BoardColumn = ({
  isOver,
  header,
  children,
  ...section
}: ComponentProps<"section"> & {
  /** Whether what someone drags would land here. */
  isOver: boolean;
  header: ReactNode;
}) => (
  <section
    {...section}
    className={cn(
      "flex h-full w-5/6 shrink-0 snap-center flex-col rounded-xl bg-muted/50 sm:w-80",
      isOver && "bg-muted ring-2 ring-ring/50 ring-inset",
    )}
  >
    {header}
    <div data-scroller className="min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-2">
      {children}
    </div>
  </section>
);
