import { Tooltip } from "@base-ui/react/tooltip";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { Kbd } from "@/components/ui/kbd";
import { TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { keyText, spokenKeys } from "@/lib/keys";

interface Told {
  label: string;
  /** The keys that do the same, such as `Mod-Shift-k`. The tooltip shows them, and a screen reader says them. */
  shortcut?: string | undefined;
  side?: ComponentProps<typeof TooltipContent>["side"];
}

/** Only one is open at a time, so a row of a long list costs no tooltip of its own. */
const shared = Tooltip.createHandle<Told>();

/** The one tooltip of the app, for the pointer and for keyboard focus. `Hint` says what it tells. */
export const Hints = ({ children }: { children: ReactNode }) => (
  <TooltipProvider>
    {children}
    <Tooltip.Root handle={shared}>
      {({ payload }) =>
        payload ? (
          <TooltipContent side={payload.side}>
            {payload.label}{" "}
            {payload.shortcut === undefined ? null : <Kbd>{keyText(payload.shortcut)}</Kbd>}
          </TooltipContent>
        ) : null
      }
    </Tooltip.Root>
  </TooltipProvider>
);

/** Tells what the button in it does. */
export const Hint = ({
  isOff = false,
  children,
  ...told
}: Told & {
  /** While the words stand on the screen anyway. */
  isOff?: boolean;
  children: ReactElement;
}) => (
  <TooltipTrigger
    handle={shared}
    payload={told}
    disabled={isOff}
    render={children}
    aria-keyshortcuts={told.shortcut === undefined ? undefined : spokenKeys(told.shortcut)}
  />
);
