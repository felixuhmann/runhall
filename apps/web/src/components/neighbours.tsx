import { ChevronDown, ChevronUp } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useNavigate } from "react-router";
import { LinkButton } from "@/components/buttons";
import { Hint } from "@/components/issues/hint";
import { Button } from "@/components/ui/button";
import { useKeys } from "@/lib/keys";

/** Where a thing stands in the list it was opened from, with the ways to those beside it. */
export function Neighbours({
  what,
  position,
  count,
  previous,
  next,
}: {
  /** Such as issue. */
  what: string;
  position: number;
  count: number;
  /** Addresses. */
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
      <Neighbour label={`Previous ${what}`} shortcut="K" icon={ChevronUp} to={previous} />
      <Neighbour label={`Next ${what}`} shortcut="J" icon={ChevronDown} to={next} />
    </>
  );
}

function Neighbour({
  label,
  shortcut,
  icon: Icon,
  to,
}: {
  label: string;
  shortcut: string;
  icon: LucideIcon;
  to: string | undefined;
}) {
  return to === undefined ? (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} disabled>
      <Icon aria-hidden />
    </Button>
  ) : (
    <Hint label={label} shortcut={shortcut}>
      <LinkButton icon={Icon} variant="ghost" size="icon-sm" to={to}>
        <span className="sr-only">{label}</span>
      </LinkButton>
    </Hint>
  );
}
