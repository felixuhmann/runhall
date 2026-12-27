import type { ReactElement } from "react";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export const Hint = ({
  label,
  shortcut,
  children,
}: {
  label: string;
  shortcut: string;
  children: ReactElement;
}) => (
  <Tooltip>
    <TooltipTrigger render={children} />
    <TooltipContent>
      {label} <Kbd>{shortcut}</Kbd>
    </TooltipContent>
  </Tooltip>
);
