import { ChevronDown, ChevronUp } from "lucide-react";
import { useNavigate } from "react-router";
import { IconLink } from "@/components/common/icon-button";
import { useKeys } from "@/hooks/use-keys";

/** Where a thing stands in the list it was opened from, with the ways to those beside it. */
export function Neighbours({
  what,
  position,
  count,
  previous,
  next,
}: {
  what: string;
  position: number;
  count: number;
  previous: string | undefined;
  next: string | undefined;
}) {
  const navigate = useNavigate();
  const go = (to: string | undefined) => {
    if (to !== undefined) {
      void navigate(to);
    }
  };
  useKeys({
    j: () => {
      go(next);
    },
    k: () => {
      go(previous);
    },
  });
  return (
    <>
      <span className="text-sm text-muted-foreground tabular-nums max-sm:hidden">
        {position} of {count}
      </span>
      <IconLink label={`Previous ${what}`} shortcut="K" icon={ChevronUp} to={previous} />
      <IconLink label={`Next ${what}`} shortcut="J" icon={ChevronDown} to={next} />
    </>
  );
}
