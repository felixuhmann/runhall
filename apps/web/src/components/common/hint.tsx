import type { ComponentProps, ReactElement } from "react";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** The one tooltip of the app, for the pointer and for keyboard focus. */
export const Hint = ({
  label,
  shortcut,
  side,
  isOff = false,
  children,
}: {
  label: string;
  /** The keys that do the same. */
  shortcut?: string | undefined;
  side?: ComponentProps<typeof TooltipContent>["side"];
  /** While the words stand on the screen anyway. */
  isOff?: boolean;
  children: ReactElement;
}) => (
  <Tooltip disabled={isOff}>
    <TooltipTrigger render={children} />
    <TooltipContent side={side}>
      {label} {shortcut === undefined ? null : <Kbd>{shortcut}</Kbd>}
    </TooltipContent>
  </Tooltip>
);
