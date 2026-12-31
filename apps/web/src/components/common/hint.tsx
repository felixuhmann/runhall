import type { ComponentProps, ReactElement } from "react";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { keyText, spokenKeys } from "@/lib/keys";

/** The one tooltip of the app, for the pointer and for keyboard focus. */
export const Hint = ({
  label,
  shortcut,
  side,
  isOff = false,
  children,
}: {
  label: string;
  /** The keys that do the same, such as `Mod-Shift-k`. The tooltip shows them, and a screen reader says them. */
  shortcut?: string | undefined;
  side?: ComponentProps<typeof TooltipContent>["side"];
  /** While the words stand on the screen anyway. */
  isOff?: boolean;
  children: ReactElement;
}) => (
  <Tooltip disabled={isOff}>
    <TooltipTrigger
      render={children}
      aria-keyshortcuts={shortcut === undefined ? undefined : spokenKeys(shortcut)}
    />
    <TooltipContent side={side}>
      {label} {shortcut === undefined ? null : <Kbd>{keyText(shortcut)}</Kbd>}
    </TooltipContent>
  </Tooltip>
);
