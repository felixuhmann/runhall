import { MoreHorizontal } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** What can be done with one thing in a list. */
export function RowMenu({
  name,
  finalFocus,
  children,
}: {
  name: string;
  children: ReactNode;
} & Pick<ComponentProps<typeof DropdownMenuContent>, "finalFocus">) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${name}`} />}
      >
        <MoreHorizontal aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56" finalFocus={finalFocus}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
