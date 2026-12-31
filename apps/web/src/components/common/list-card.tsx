import { cn } from "cn";
import type { ReactNode } from "react";

/** A short list with a border and its title above. */
export const ListCard = ({
  title,
  isBare = false,
  head,
  className,
  children,
}: {
  title: string;
  /** Without anything in the list only what stands beside the title is left. */
  isBare?: boolean;
  /** Stands beside the title. */
  head: ReactNode;
  className?: string;
  children: ReactNode;
}) => (
  <section
    aria-label={title}
    className={cn("text-sm", !isBare && "overflow-hidden rounded-xl border", className)}
  >
    <div className={cn("flex items-center gap-3", !isBare && "h-11 pr-2 pl-4")}>
      {isBare ? null : <h2 className="font-semibold">{title}</h2>}
      {head}
    </div>
    {children}
  </section>
);
