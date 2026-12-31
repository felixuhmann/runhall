import { cn } from "cn";
import type { ReactNode } from "react";

/** A part of the column beside something, such as the contacts of a deal. */
export const SideSection = ({
  label,
  title = label,
  className,
  children,
}: {
  label: string;
  /** What stands above it, or null when its parts have titles of their own. */
  title?: ReactNode;
  /** Only how far apart its parts stand. */
  className?: string;
  children: ReactNode;
}) => (
  <section
    aria-label={label}
    className={cn("mt-6 grid grid-cols-1 content-start gap-1 text-sm", className)}
  >
    {title === null ? null : <SideTitle>{title}</SideTitle>}
    {children}
  </section>
);

export const SideTitle = ({ children }: { children: ReactNode }) => (
  <h2 className="text-muted-foreground">{children}</h2>
);
