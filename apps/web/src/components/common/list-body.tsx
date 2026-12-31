import type { ReactNode } from "react";

/** The part of a filled screen where a table scrolls. */
export const ListBody = ({ children }: { children: ReactNode }) => (
  <div data-scroller className="h-full overflow-y-auto border-t px-4 pb-16">
    {children}
  </div>
);
